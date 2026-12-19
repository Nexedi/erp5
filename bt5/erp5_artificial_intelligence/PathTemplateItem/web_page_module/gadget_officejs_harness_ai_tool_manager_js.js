/*global window, document, rJS, RSVP */
/*jslint nomen: true, indent: 2, maxerr: 3 */
(function (window, rJS, RSVP) {
  "use strict";

  var STATIC_TOOL_NAME_LIST = [
      "run_javascript",
      "run_wasm",
      "http_request",
      "read_document",
      "load_skill",
      "execution_plan",
      "define_tool",
      "spawn_subagent",
      "read_cache",
      "visualisation"
    ],
    SELF_IMPROVEMENT_TOOL_NAME_LIST = ["run_evaluation", "harness_version"],
    // Result of the tool calls of a response cut by the max output tokens:
    // their arguments may be incomplete (a cut string can still parse), so
    // none of them is run.
    TRUNCATED_TOOL_CALL_RESULT = "Not run: the response hit the max output tokens, so the arguments of " +
      "this call may be incomplete. Re-issue the tool call with complete arguments, splitting large " +
      "content over several calls if needed.",
    TURN_LIMIT_TOOL_CALL_RESULT = "Not run: turn limit reached.",
    TOOL_CALL_REPEAT_LIMIT = 3,
    // Only the tool calls of the last TOOL_CALL_REPEAT_WINDOW assistant
    // turns are counted.
    TOOL_CALL_REPEAT_WINDOW = 12,
    // Is it really a good idea ?
    // If it happends, it means probably that the tool is bad defined
    // at HIDE_LIMIT the tool is dropped from the tool list sent to the LLM,
    // at STOP_LIMIT the agent loop stops instead of calling the LLM again.
    TOOL_CALL_REPEAT_HIDE_LIMIT = 4,
    // Written in the tool result that removes a tool: finding it in the
    // message_list keeps that tool removed for the rest of the task.
    TOOL_DISABLED_NOTICE = "This tool is now disabled for the rest of this task.",
    TOOL_CALL_REPEAT_STOP_LIMIT = 5,
    USER_REFUSED_TOOL_CALL_RESULT = "Not run: the user refused this call. Do not try to get the same " +
      "result another way: go on with the results you have, or ask the user.",
    TOOL_IMAGE_MESSAGE_PREFIX = "Attached image(s) from tool result: ";

  function isUntrustedMessageList(message_list, tool_list) {
    return message_list.some(function (message) {
      var tool;
      if (message.role === "tool") {
        tool = findClientTool(message.name, tool_list);
        return !tool || Boolean(tool.definition.untrusted_output);
      }
      return window.ChatToolCommon.isSummaryMessage(message);
    });
  }

  function getToolImageMessageList(result_list) {
    var image_result_list = result_list.filter(function (tool_result) {
      return tool_result.image_url;
    });
    if (!image_result_list.length) {
      return [];
    }
    return [{
      role: "user",
      content: [{type: "text", text: TOOL_IMAGE_MESSAGE_PREFIX + image_result_list.map(function (tool_result) {
        return tool_result.image_name;
      }).join(", ")}].concat(image_result_list.map(function (tool_result) {
        return {type: "image_url", image_url: {url: tool_result.image_url}};
      }))
    }];
  }

  function isToolImageMessage(message) {
    return Array.isArray(message.content) && message.content[0].type === "text" &&
      message.content[0].text.indexOf(TOOL_IMAGE_MESSAGE_PREFIX) === 0;
  }

  function findClientTool(name, tool_list) {
    var i;
    for (i = 0; i < tool_list.length; i += 1) {
      if (tool_list[i].definition.name === name) {
        return tool_list[i];
      }
    }
    return null;
  }


  // The result of the tool call, with duration_ms: how long the tool ran.
  function runClientToolCall(tool_call, tool_list) {
    var tool = findClientTool(tool_call.function.name, tool_list),
      args = window.ChatToolCommon.parseToolCallArguments(tool_call.function.arguments),
      start_time = Date.now(),
      validation,
      result;
    if (args === null) {
      return {
        tool_call_id: tool_call.id,
        name: tool_call.function.name,
        content: "Error: the arguments of this \"" + tool_call.function.name + "\" call are not a valid " +
          "JSON object, so the tool was not run. Received: " +
          (tool_call.function.arguments.length > 500 ?
              tool_call.function.arguments.slice(0, 500) + "..." : tool_call.function.arguments) +
          "\nRe-issue the call with valid JSON arguments."
      };
    }
    if (!tool) {
      result = "Error: no such client tool \"" + tool_call.function.name + "\"";
      return {
        tool_call_id: tool_call.id,
        name: tool_call.function.name,
        content: result
      };
    }
    validation = validateArguments(tool.definition.parameters, args);
    if (validation.error_list.length) {
      return {
        tool_call_id: tool_call.id,
        name: tool_call.function.name,
        content: "Error: the arguments of this \"" + tool_call.function.name + "\" call do not match its " +
          "parameters, so the tool was not run:\n- " + validation.error_list.join("\n- ") +
          "\nReceived: " + (tool_call.function.arguments.length > 500 ?
              tool_call.function.arguments.slice(0, 500) + "..." : tool_call.function.arguments) +
          "\nRe-issue the call with valid arguments."
      };
    }
    args = validation.args;
    return new RSVP.Queue()
      .push(function () {
        return tool.gadget ? tool.gadget.execute(args) : tool.execute(args);
      })
      .push(function (result) {
        var is_structured_result = Boolean(result && typeof result === "object" && result.hasOwnProperty("content")),
          content = is_structured_result ? result.content : result;
        return Object.assign({}, is_structured_result ? result : {}, {
          tool_call_id: tool_call.id,
          name: tool_call.function.name,
          content: typeof content === "string" ? content : JSON.stringify(content),
          duration_ms: Date.now() - start_time
        });
      }, function (e) {
      result = "Error running tool \"" + tool_call.function.name + "\": " + JSON.stringify(e, Object.getOwnPropertyNames(e));
      return {
        tool_call_id: tool_call.id,
        name: tool_call.function.name,
        content: result,
        duration_ms: Date.now() - start_time
      };
    });
  }


  // The index of the first message of the current turn: the one after the
  // last user message. The tool calls of the earlier answers, replayed in
  // the history, do not count as repeats: the user may ask the same again.
  function getTurnStartIndex(message_list) {
    var i;
    for (i = message_list.length - 1; i >= 0; i -= 1) {
      if (message_list[i].role === "user" && !isToolImageMessage(message_list[i])) {
        return i + 1;
      }
    }
    return 0;
  }

  // How many times each tool call (same name, same arguments) appears in
  // the last TOOL_CALL_REPEAT_WINDOW assistant turns of the current turn of
  // message_list, keyed by the JSON of its name and arguments.
  function countToolCalls(message_list) {
    var count_dict = {}, turn_count = 0, i, j, message, key,
      turn_start_index = getTurnStartIndex(message_list);
    for (i = message_list.length - 1; i >= turn_start_index && turn_count < TOOL_CALL_REPEAT_WINDOW; i -= 1) {
      message = message_list[i];
      if (message.role === "assistant" && message.tool_calls && message.tool_calls.length) {
        turn_count += 1;
        for (j = 0; j < message.tool_calls.length; j += 1) {
          key = JSON.stringify([message.tool_calls[j].function.name, message.tool_calls[j].function.arguments]);
          if (!count_dict.hasOwnProperty(key)) {
            count_dict[key] = { name: message.tool_calls[j].function.name, count: 0 };
          }
          count_dict[key].count += 1;
        }
      }
    }
    return count_dict;
  }

  function isRepeatAllowedTool(tool_call, tool_list) {
    var tool = findClientTool(tool_call.function.name, tool_list);
    return Boolean(tool && tool.definition && tool.definition.allow_repeat);
  }

  function getDisabledToolNameList(message_list) {
    var name_list = [], i, message;
    for (i = getTurnStartIndex(message_list); i < message_list.length; i += 1) {
      message = message_list[i];
      if (message.role === "tool" && message.name && typeof message.content === "string" &&
          message.content.indexOf(TOOL_DISABLED_NOTICE) !== -1 && name_list.indexOf(message.name) === -1) {
        name_list.push(message.name);
      }
    }
    return name_list;
  }

  function runOneClientToolCall(tool_call, message_list, tool_list) {
    var repeat_count;
    if (isRepeatAllowedTool(tool_call, tool_list)) {
      return runClientToolCall(tool_call, tool_list);
    }
    repeat_count = (countToolCalls(message_list)[
      JSON.stringify([tool_call.function.name, tool_call.function.arguments])
    ] || { count: 0 }).count;
    if (repeat_count >= TOOL_CALL_REPEAT_LIMIT) {
      return {
        tool_call_id: tool_call.id,
        name: tool_call.function.name,
        content: "Not run: you already made this exact call (" +
          (tool_call.function.arguments.length > 300 ?
              tool_call.function.arguments.slice(0, 300) + "..." : tool_call.function.arguments) + ") " +
          (repeat_count - 1) + " time(s), and the same call gives the same result. Change the " +
          "arguments, use another tool, or report the failure." +
          (repeat_count >= TOOL_CALL_REPEAT_HIDE_LIMIT ?
              " " + TOOL_DISABLED_NOTICE :
              " Calls of this tool with other arguments are still allowed, but if you make this " +
              "exact call once more, the whole tool is disabled for the rest of this task.")
      };
    }
    if (getDisabledToolNameList(message_list).indexOf(tool_call.function.name) !== -1) {
      return {
        tool_call_id: tool_call.id,
        name: tool_call.function.name,
        content: "Not run: the same call was repeated too often. " + TOOL_DISABLED_NOTICE +
          " Use another tool, or the results you have."
      };
    }
    return runClientToolCall(tool_call, tool_list);
  }

  // The element to show in the answer for a tool call with its result
  // content, from the getResultDom method of its tool if it has one (eg.
  // visualisation), or null. auto_run: an app runs at once.
  function getToolResultDom(tool_call, content, tool_list, displayed, auto_run) {
    var tool = findClientTool(tool_call["function"].name, tool_list),
      args;
    if (!tool || !tool.gadget || typeof tool.gadget.getResultDom !== "function") {
      return null;
    }
    args = window.ChatToolCommon.parseToolCallArguments(tool_call["function"].arguments);
    if (args === null) {
      return null;
    }
    return tool.gadget.getResultDom(args, content, displayed, auto_run);
  }

  function getNotRunToolResultList(tool_call_list, content) {
    return tool_call_list.map(function (tool_call) {
      return {
        tool_call_id: tool_call.id,
        name: tool_call["function"].name,
        content: content
      };
    });
  }

  function getToolDefinitionList(tool_list, message_list, excluded_tool_name_list) {
    var count_dict = countToolCalls(message_list),
      hidden_tool_name_list = getDisabledToolNameList(message_list).concat(excluded_tool_name_list || []);
    Object.keys(count_dict).forEach(function (key) {
      var name = count_dict[key].name,
        count = count_dict[key].count;
      if (isRepeatAllowedTool({ "function": { name: name } }, tool_list)) {
        return;
      }
      if (count >= TOOL_CALL_REPEAT_STOP_LIMIT) {
        throw new Error("Stopped: the model kept calling \"" + name +
          "\" with the same arguments " + count + " times in the last " + TOOL_CALL_REPEAT_WINDOW +
          " turns after being told to stop.");
      }
      if (count >= TOOL_CALL_REPEAT_HIDE_LIMIT) {
        hidden_tool_name_list.push(name);
      }
    });
    return tool_list.filter(function (tool) {
      return hidden_tool_name_list.indexOf(tool.definition.name) === -1;
    }).map(function (tool) {
      return {
        type: "function",
        "function": {
          name: tool.definition.name,
          description: tool.definition.description,
          parameters: tool.definition.parameters
        }
      };
    });
  }



  function isOfType(value, type) {
    if (type === "integer") {
      return typeof value === "number" && Math.floor(value) === value;
    }
    if (type === "array") {
      return Array.isArray(value);
    }
    if (type === "object") {
      return Boolean(value) && typeof value === "object" && !Array.isArray(value);
    }
    if (type === "null") {
      return value === null;
    }
    return typeof value === type;
  }

  // args checked against the JSON schema of the parameters of a tool: type,
  // required, enum, properties (no other property is accepted), items.
  // A number or a boolean given as a string is converted, and a property set
  // to null is left out. Returns {args, error_list}.
  function validateArguments(schema, args) {
    var error_list = [];

    function check(value, value_schema, path) {
      var type_list,
        converted,
        result;
      if (!value_schema || typeof value_schema !== "object") {
        return value;
      }
      type_list = value_schema.type === undefined ? [] :
          (Array.isArray(value_schema.type) ? value_schema.type : [value_schema.type]);
      if (type_list.length && !type_list.some(function (type) {
          return isOfType(value, type);
        })) {
        if (typeof value === "string" && (type_list.indexOf("number") !== -1 ||
            type_list.indexOf("integer") !== -1) && value.trim() !== "" && !isNaN(Number(value))) {
          converted = Number(value);
        } else if (value === "true" || value === "false") {
          converted = value === "true";
        }
        if (converted === undefined || !type_list.some(function (type) {
            return isOfType(converted, type);
          })) {
          error_list.push(path + ": must be " + type_list.join(" or ") + ", got " + JSON.stringify(value));
          return value;
        }
        value = converted;
      }
      if (value_schema["enum"] && value_schema["enum"].indexOf(value) === -1) {
        error_list.push(path + ": must be one of " + JSON.stringify(value_schema["enum"]) + ", got " +
          JSON.stringify(value));
      }
      if (Array.isArray(value) && value_schema.items) {
        return value.map(function (item, index) {
          return check(item, value_schema.items, path + "[" + index + "]");
        });
      }
      if (isOfType(value, "object") && value_schema.properties) {
        result = {};
        Object.keys(value).forEach(function (name) {
          var name_path = path ? path + "." + name : name;
          if (value[name] === null && (value_schema.required || []).indexOf(name) === -1) {
            return;
          }
          if (!value_schema.properties.hasOwnProperty(name)) {
            error_list.push(name_path + ": not a parameter of this tool (its parameters: " +
              Object.keys(value_schema.properties).join(", ") + ")");
            return;
          }
          result[name] = check(value[name], value_schema.properties[name], name_path);
        });
        (value_schema.required || []).forEach(function (name) {
          if (!result.hasOwnProperty(name)) {
            error_list.push((path ? path + "." + name : name) + ": required");
          }
        });
        return result;
      }
      return value;
    }

    args = check(args, schema, "");
    return { args: args, error_list: error_list };
  }

  rJS(window)
    .declareAcquiredMethod("refreshMcpServerAuth", "refreshMcpServerAuth")
    .declareAcquiredMethod("getDefinedToolList", "getDefinedToolList")
    .declareAcquiredMethod("storeDefinedTool", "storeDefinedTool")
    .declareAcquiredMethod("notifyToolResult", "notifyToolResult")

    .declareMethod('render', function (options) {
      var gadget = this;
      gadget.options = options;
      gadget.allowed_key_dict = {};
      gadget.mcp_unavailable_list = [];
      return new RSVP.Queue(RSVP.all([
        new RSVP.Queue(RSVP.all(STATIC_TOOL_NAME_LIST.concat(
          options.self_improvement_case_id_list && options.self_improvement_case_id_list.length ?
              SELF_IMPROVEMENT_TOOL_NAME_LIST : []
        ).map(function (name) {
          return gadget.getDeclaredGadget("tool_" + name);
        })))
          .push(function (tool_gadget_list) {
            return new RSVP.Queue(RSVP.all(tool_gadget_list.map(function (tool_gadget) {
                return tool_gadget.render(options);
              })))
              .push(function () {
                return RSVP.all(tool_gadget_list.map(function (tool_gadget) {
                  return tool_gadget.getDefinition();
                }));
              })
              .push(function (definition_list) {
                return tool_gadget_list.map(function (tool_gadget, i) {
                  return { gadget: tool_gadget, definition: definition_list[i] };
                });
              });
          }),
        window.ChatMCP.buildToolList(
          options.mcp_server_list,
          function onMcpAuthExpired(server_config) {
            return gadget.refreshMcpServerAuth(server_config);
          },
          function onMcpUnavailable(server_config, message) {
            gadget.mcp_unavailable_list.push(
              "MCP server \"" + server_config.name + "\" unavailable, its tools are not offered: " + message
            );
          }
        ),
        gadget.getDefinedToolList()
      ]))
        .push(function (result_list) {
          gadget.tool_list = result_list[0].concat(result_list[1]);
          return RSVP.all(result_list[2].filter(function (spec) {
            return !findClientTool(spec.name, gadget.tool_list);
          }).map(function (spec) {
            return gadget.createDynamicToolEntry(spec);
          }));
        })
        .push(function (entry_list) {
          gadget.tool_list = gadget.tool_list.concat(entry_list);
        });
    })
    .declareMethod('createDynamicToolEntry', function (spec) {
      var gadget = this,
        scope = "tool_dynamic_" + spec.name;
      return gadget.declareGadget("gadget_officejs_harness_ai_tool_dynamic.html", { scope: scope })
        .push(function (tool_gadget) {
          return tool_gadget.setDefinition(spec)
            .push(function () {
              return {
                gadget: tool_gadget,
                definition: { name: spec.name, description: spec.description, parameters: spec.parameters || { type: "object", properties: {} } },
                dynamic: true,
                spec: spec,
                scope: scope
              };
            });
        });
    })
    // For the tools: runs a job ("js", "wasm" or "compile_check") of the
    // sandbox worker, isolated from the application and without network.
    .allowPublicAcquisition('runSandboxJob', function (argument_list) {
      // A new iframe for each job, removed at its end: an iframe gadget
      // needs an element in the document, where the tool manager is not yet
      // when its sub gadgets are declared.
      var gadget = this,
        // Holds the element of the gadget, which declareGadget replaces by
        // a copy: removing it removes the iframe, even if the declaration
        // failed.
        container = document.createElement("div");

      gadget.element.querySelector(".sandbox").appendChild(container);
      return gadget.declareGadget("../sandbox/gadget_officejs_harness_ai_sandbox.html", {
        scope: "sandbox",
        sandbox: "iframe",
        element: container.appendChild(document.createElement("div"))
      })
        .push(function (sandbox_gadget) {
          return sandbox_gadget.render(argument_list[0], argument_list[1], argument_list[2]);
        })
        .push(function (result) {
          container.parentNode.removeChild(container);
          return result;
        }, function (error) {
          container.parentNode.removeChild(container);
          throw error;
        });
    })
    // Called by the agent when the processing ends, once its answer is
    // stored: removes what the cancelled jobs left, and the execution plan
    // is no more the one updated by the processing.
    .declareMethod('clean', function () {
      var gadget = this,
        element = gadget.element.querySelector(".sandbox");
      while (element.firstChild) {
        element.removeChild(element.firstChild);
      }
      return gadget.getDeclaredGadget("tool_execution_plan")
        .push(function (tool_gadget) {
          return tool_gadget.clean();
        })
        .push(function () {
          return gadget.getDeclaredGadget("confirmation");
        })
        .push(function (confirmation_gadget) {
          return confirmation_gadget.close();
        });
    })
    .declareMethod('setExecutionPlan', function (execution_plan) {
      return this.getDeclaredGadget("tool_execution_plan")
        .push(function (tool_gadget) {
          return tool_gadget.setExecutionPlan(execution_plan);
        });
    })
    // The execution plan set or updated by the processing, or null.
    .declareMethod('getExecutionPlan', function () {
      return this.getDeclaredGadget("tool_execution_plan")
        .push(function (tool_gadget) {
          return tool_gadget.getExecutionPlan();
        });
    })
    // The messages of the history with the long arguments of their tool
    // calls cut, readable with read_cache (see its limitToolArgument).
    .declareMethod('limitToolArgument', function (message_list) {
      return this.getDeclaredGadget("tool_read_cache")
        .push(function (read_cache) {
          return read_cache.limitToolArgument(message_list);
        });
    })
    // Why configured MCP servers offer no tools, found when rendered.
    .declareMethod('getMcpUnavailableList', function () {
      return this.mcp_unavailable_list || [];
    })
    .declareMethod('getToolDefinitionList', function (message_list, excluded_tool_name_list) {
      return getToolDefinitionList(this.tool_list, message_list, excluded_tool_name_list);
    })
    .allowPublicAcquisition('getToolDefinitionList', function (argument_list) {
      return getToolDefinitionList(this.tool_list, argument_list[0], argument_list[1]);
    })
    .declareMethod('askConfirmationList', function (tool_call_list, tool_list) {
      var gadget = this,
        refused_dict = {},
        queue = new RSVP.Queue();
      tool_call_list.forEach(function (tool_call) {
        queue
          .push(function () {
            var tool = findClientTool(tool_call["function"].name, tool_list),
              args = window.ChatToolCommon.parseToolCallArguments(tool_call["function"].arguments);
            if (!tool || !args || !tool.gadget || typeof tool.gadget.getConfirmation !== "function") {
              return null;
            }
            return tool.gadget.getConfirmation(args);
          })
          .push(function (confirmation) {
            if (!confirmation || gadget.allowed_key_dict[confirmation.key] ||
                (confirmation.accept_key_list || []).some(function (key) {
                  return gadget.allowed_key_dict[key];
                })) {
              return;
            }
            return gadget.getDeclaredGadget("confirmation")
              .push(function (confirmation_gadget) {
                return confirmation_gadget.ask(confirmation);
              })
              .push(function (choice) {
                if (choice === "task") {
                  gadget.allowed_key_dict[confirmation.key] = true;
                } else if (choice !== "once") {
                  refused_dict[tool_call.id] = true;
                }
              });
          });
      });
      return queue.push(function () {
        return refused_dict;
      });
    })
    .declareMethod('runToolCallList', function (tool_call_list, message_list, option_dict) {
      var gadget = this,
        tool_list = gadget.tool_list,
        result_list = [],
        refused_dict = {};
      option_dict = option_dict || {};

      function runCall(tool_call) {
        if (refused_dict[tool_call.id]) {
          return {
            tool_call_id: tool_call.id,
            name: tool_call["function"].name,
            content: USER_REFUSED_TOOL_CALL_RESULT
          };
        }
        return runOneClientToolCall(tool_call, message_list, tool_list);
      }

      // Tools hidden from this caller (eg. spawn_subagent for a sub-agent)
      // are not run even if the model calls them anyway.
      if (option_dict.excluded_tool_name_list && option_dict.excluded_tool_name_list.length) {
        tool_list = tool_list.filter(function (tool) {
          return option_dict.excluded_tool_name_list.indexOf(tool.definition.name) === -1;
        });
      }

      return new RSVP.Queue()
        .push(function () {
          if (!gadget.options.ask_tool_confirmation ||
              option_dict.turn_limit_reached || option_dict.finish_reason === "length" ||
              !(option_dict.ask_tool_confirmation || isUntrustedMessageList(message_list, gadget.tool_list))) {
            return;
          }
          return gadget.askConfirmationList(tool_call_list, tool_list)
            .push(function (result) {
              refused_dict = result;
            });
        })
        .push(function () {
          return gadget.getDeclaredGadget("tool_read_cache");
        })
        .push(function (read_cache) {
          var queue;
          if (option_dict.turn_limit_reached) {
            result_list = getNotRunToolResultList(tool_call_list, TURN_LIMIT_TOOL_CALL_RESULT);
            return option_dict.notify_tool_result && RSVP.all(result_list.map(function (tool_result) {
              return gadget.notifyToolResult(tool_result);
            }));
          }
          if (option_dict.finish_reason === "length") {
            result_list = getNotRunToolResultList(tool_call_list, TRUNCATED_TOOL_CALL_RESULT);
            return option_dict.notify_tool_result && RSVP.all(result_list.map(function (tool_result) {
              return gadget.notifyToolResult(tool_result);
            }));
          }
          if (!tool_call_list.some(function (tool_call) {
              var tool = findClientTool(tool_call.function.name, tool_list);
              return Boolean(tool && tool.definition && tool.definition.executionMode === "sequential");
            })) {
            return RSVP.all(tool_call_list.map(function (tool_call, i) {
              return new RSVP.Queue(runCall(tool_call))
                .push(function (tool_result) {
                  result_list[i] = tool_result;
                  return read_cache.limitToolOutput(tool_result.content);
                })
                .push(function (limited) {
                  result_list[i].content = limited.content;
                  result_list[i].cache_id = limited.cache_id;
                  result_list[i].full_content = limited.full_content;
                  if (option_dict.notify_tool_result) {
                    return new RSVP.Queue(getToolResultDom(tool_call, limited.content, tool_list, result_list[i].displayed, true))
                      .push(function (result_dom) {
                        result_list[i].result_dom = result_dom;
                        return gadget.notifyToolResult(result_list[i]);
                      });
                  }
                });
            }));
          }
          // At least one call in this round targets a tool that mutates shared
          // gadget state (e.g. execution_plan, define_tool) - run
          // the whole round one at a time instead of in parallel, so two such
          // calls in the same round can never race each other.
          queue = new RSVP.Queue();
          tool_call_list.forEach(function (tool_call, i) {
            queue
              .push(function () {
                return runCall(tool_call);
              })
              .push(function (tool_result) {
                result_list[i] = tool_result;
                return read_cache.limitToolOutput(tool_result.content);
              })
              .push(function (limited) {
                result_list[i].content = limited.content;
                result_list[i].cache_id = limited.cache_id;
                result_list[i].full_content = limited.full_content;
                if (option_dict.notify_tool_result) {
                  return new RSVP.Queue(getToolResultDom(tool_call, limited.content, tool_list, result_list[i].displayed, true))
                    .push(function (result_dom) {
                      result_list[i].result_dom = result_dom;
                      return gadget.notifyToolResult(result_list[i]);
                    });
                }
              });
          });
          return queue;
        })
        // message_list: the tool messages to send to the model.
        // usage_totals_list: the LLM usage of the tools which have one (eg. a
        // sub-agent)
        .push(function () {
          return {
            message_list: result_list.map(function (tool_result) {
              return {
                role: "tool",
                tool_call_id: tool_result.tool_call_id,
                name: tool_result.name,
                content: tool_result.content,
                cache_id: tool_result.cache_id
              };
            }).concat(getToolImageMessageList(result_list)),
            usage_totals_list: result_list.map(function (tool_result) {
              return tool_result.usage_totals;
            }).filter(Boolean)
          };
        });
    })
    // The elements to show in a stored answer, from its trace: for each tool
    // call with a result, in the order of the results.
    .declareMethod('getToolResultDomList', function (tool_message_list) {
      var tool_list = this.tool_list,
        tool_call_dict = {},
        promise_list = [],
        i,
        j;
      for (i = 0; i < tool_message_list.length; i += 1) {
        if (tool_message_list[i].role === "assistant" && tool_message_list[i].tool_calls) {
          for (j = 0; j < tool_message_list[i].tool_calls.length; j += 1) {
            tool_call_dict[tool_message_list[i].tool_calls[j].id] = tool_message_list[i].tool_calls[j];
          }
        }
      }
      for (i = 0; i < tool_message_list.length; i += 1) {
        if (tool_message_list[i].role === "tool" &&
            tool_call_dict.hasOwnProperty(tool_message_list[i].tool_call_id)) {
          promise_list.push(getToolResultDom(tool_call_dict[tool_message_list[i].tool_call_id],
            tool_message_list[i].content, tool_list, tool_message_list[i].displayed));
        }
      }
      return new RSVP.Queue(RSVP.all(promise_list))
        .push(function (element_list) {
          return element_list.filter(Boolean);
        });
    })
    .allowPublicAcquisition('runToolCallList', function (argument_list) {
      return this.runToolCallList(argument_list[0], argument_list[1], argument_list[2]);
    })
    .allowPublicAcquisition('isToolNameTaken', function (argument_list) {
      var name = argument_list[0];
      return this.tool_list.some(function (tool) { return tool.definition.name === name; });
    })
    .allowPublicAcquisition('persistAndRegisterDynamicTool', function (argument_list) {
      var gadget = this,
        spec = argument_list[0];
      return gadget.storeDefinedTool(spec)
        .push(function () {
          return gadget.createDynamicToolEntry(spec);
        })
        .push(function (entry) {
          gadget.tool_list.push(entry);
        });
    })
    .allowPublicAcquisition('listDynamicToolSpecs', function () {
      return this.tool_list.filter(function (tool) {
        return tool.dynamic;
      }).map(function (tool) {
        return tool.spec;
      });
    })
    .allowPublicAcquisition('undefineDynamicTool', function (argument_list) {
      var gadget = this,
        name = argument_list[0],
        i;
      for (i = 0; i < gadget.tool_list.length; i += 1) {
        if (gadget.tool_list[i].definition.name === name) {
          if (!gadget.tool_list[i].dynamic) {
            return "not_dynamic";
          }
          gadget.dropGadget(gadget.tool_list[i].scope);
          gadget.tool_list.splice(i, 1);
          return "removed";
        }
      }
      return "not_found";
    });
}(window, rJS, RSVP));
