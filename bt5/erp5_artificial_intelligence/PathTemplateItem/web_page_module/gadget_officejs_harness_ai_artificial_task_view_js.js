/*global window, rJS, RSVP, SimpleQuery, ComplexQuery, AbortController, TextDecoder, jIO, Blob */
/*jslint nomen: true, indent: 2, maxerr: 3 */
(function (window, rJS, RSVP, SimpleQuery, ComplexQuery) {
  "use strict";

  // Fields in which OpenAI-compatible servers stream the model reasoning
  // (llama.cpp and vLLM use reasoning_content). Some servers send the same
  // text in two of them, so only the first field seen is kept.
  var REASONING_FIELD_LIST = ["reasoning_content", "reasoning", "reasoning_text"];


  function applyStreamChunk(json, state) {
    var choice = json.choices && json.choices[0], delta, grew = false, i, field;
    if (json.error) {
      state.error = json.error;
      return false;
    }
    if (json.usage) {
      state.usage = json.usage;
    }
    if (!choice) {
      return false;
    }
    if (choice.finish_reason) {
      state.finish_reason = choice.finish_reason;
    }
    delta = choice.delta || {};
    for (i = 0; i < REASONING_FIELD_LIST.length; i += 1) {
      field = REASONING_FIELD_LIST[i];
      if (typeof delta[field] === "string" && delta[field] &&
          (state.reasoning_field === null || state.reasoning_field === field)) {
        state.reasoning_field = field;
        state.reasoning += delta[field];
        grew = true;
      }
    }
    if (delta.content) {
      state.content += delta.content;
      grew = true;
    }
    if (delta.tool_calls) {
      delta.tool_calls.forEach(function (tc) {
        var index = tc.index || 0, entry = state.tool_call_list[index];
        if (!entry) {
          entry = {id: tc.id || "", type: tc.type || "function", "function": {name: "", arguments: ""}};
          state.tool_call_list[index] = entry;
        }
        if (tc.id) {
          entry.id = tc.id;
        }
        if (tc["function"]) {
          if (tc["function"].name) {
            entry["function"].name += tc["function"].name;
          }
          if (tc["function"].arguments) {
            entry["function"].arguments += tc["function"].arguments;
          }
        }
      });
    }
    return grew;
  }

  function consumeOpenAIStream(response, on_delta, start_time) {
    var reader = response.body.getReader(),
      read_loop = new RSVP.Queue(),
      decoder = new TextDecoder(),
      buffer = "",
      state = {content: "", reasoning: "", reasoning_field: null, usage: null, finish_reason: null,
        done: false, first_token_time: null, error: null,
        // The tool calls, by their index in the stream.
        tool_call_list: []};

    // A frame may hold several "data:" lines: per the SSE spec they are one
    // value joined by "\n".
    // Returns whether the content or the reasoning grew.
    function handleFrame(frame) {
      var data_line_list, data_line, json;
      data_line_list = frame.split("\n").filter(function (line) {
        return line.indexOf("data:") === 0;
      });
      if (!data_line_list.length) {
        return false;
      }
      data_line = data_line_list.map(function (line) {
        return line.slice(line.charAt(5) === " " ? 6 : 5);
      }).join("\n").trim();
      if (data_line === "[DONE]") {
        state.done = true;
        return false;
      }
      if (data_line === "") {
        return false;
      }
      try {
        json = JSON.parse(data_line);
      } catch (ignore) {
        return false;
      }
      if (state.first_token_time === null && json.choices && json.choices.length) {
        state.first_token_time = Date.now();
      }
      return applyStreamChunk(json, state);
    }

    function loop() {
      var tool_calls, timing, usage, result;
      read_loop
        .push(function () {
          return reader.read();
        })
        .push(function (step) {
          var split,
            grew = false;
          if (step.done) {
            if (buffer) {
              handleFrame(buffer.replace(/\r/g, "\n"));
            }
            if (state.error) {
              throw new Error(typeof state.error === "string" ? state.error :
                (state.error.message || JSON.stringify(state.error)));
            }
            // A forwarder relays the stream until its end of file: if the LLM
            // server connection breaks, the stream just ends, without
            // finish_reason nor [DONE]. Its content is then incomplete.
            if (!state.done && !state.finish_reason) {
              throw new Error("LLM stream ended before the end of the response: the connection was lost");
            }
            tool_calls = state.tool_call_list.filter(Boolean);
            timing = {
              duration_ms: Date.now() - start_time,
              first_token_ms: state.first_token_time === null ? null : state.first_token_time - start_time
            };
            // The usage reported by the server (0 if it did not), in the shape
            // of the usage totals the callers add up (ChatToolCommon.addUsageTotals).
            // cached_tokens: the prompt tokens read from the prompt cache of the
            // server (prompt_tokens_details.cached_tokens of OpenAI, vLLM,
            // llama.cpp and OpenRouter, prompt_cache_hit_tokens of DeepSeek).
            usage = state.usage || {};
            usage = {
              call_count: 1,
              prompt_tokens: usage.prompt_tokens || 0,
              completion_tokens: usage.completion_tokens || 0,
              total_tokens: usage.total_tokens || ((usage.prompt_tokens || 0) + (usage.completion_tokens || 0)),
              cached_tokens: (usage.prompt_tokens_details && usage.prompt_tokens_details.cached_tokens) ||
                usage.prompt_cache_hit_tokens || 0,
              duration_ms: timing.duration_ms
            };
            result = {content: state.content, reasoning: state.reasoning, finish_reason: state.finish_reason,
              usage: usage, timing: timing};
            if (tool_calls.length) {
              result.tool_calls = tool_calls;
              // The assistant message to append to the conversation before the
              // tool results. The reasoning is sent back in the field the server
              // used, so the model still sees why it made these calls.
              result.message = {role: "assistant", content: state.content, tool_calls: tool_calls};
              if (state.reasoning) {
                result.message[state.reasoning_field] = state.reasoning;
              }
            }
            return result;
          }
          // Servers may frame events with "\r\n": normalize before splitting.
          // A lone "\r" at the end may be the first half of a "\r\n" split
          // across two reads, so it waits for the next one.
          buffer = (buffer + decoder.decode(step.value, {stream: true})).replace(/\r\n|\r(?!$)/g, "\n");
          split = buffer.indexOf("\n\n");
          while (split !== -1) {
            grew = handleFrame(buffer.slice(0, split)) || grew;
            buffer = buffer.slice(split + 2);
            split = buffer.indexOf("\n\n");
          }
          loop();
          // Shown once per chunk, and waited for, before the next chunk: a
          // later display, like the one of the final answer, can not come
          // before it.
          if (grew && on_delta) {
            return on_delta({content: state.content, reasoning: state.reasoning});
          }
        });
    }

    loop();
    return read_loop;
  }

  rJS(window)
    .declareAcquiredMethod("updateHeader", "updateHeader")
    .declareAcquiredMethod("getSettingList", "getSettingList")
    .declareAcquiredMethod("setSettingList", "setSettingList")
    .declareAcquiredMethod("jio_allDocs", "jio_allDocs")
    .declareAcquiredMethod("jio_getAttachment", "jio_getAttachment")
    .declareAcquiredMethod("jio_putAttachment", "jio_putAttachment")
    .declareAcquiredMethod("jio_post", "jio_post")
    .declareAcquiredMethod("jio_get", "jio_get")
    .declareAcquiredMethod("jio_put", "jio_put")
    .declareAcquiredMethod("jio_remove", "jio_remove")
    .declareAcquiredMethod("getUrlFor", "getUrlFor")

    .declareAcquiredMethod("notifySubmitted", "notifySubmitted")

    .allowPublicAcquisition('jio_putAttachment', function (argument_list) {
      var attachment = argument_list[2];
      return this.jio_putAttachment(argument_list[0], argument_list[1],
        (attachment && attachment.data_url) ? jIO.util.dataURItoBlob(attachment.data_url) : attachment,
        argument_list[3]);
    })
    .allowPublicAcquisition('getCommentPostList', function (argument_list) {
      var gadget = this,
        document_id = argument_list[0];
      // The local storage (indexeddb) can not run a query: jIO reads all its
      // documents for each allDocs. So the lines and their execution plans
      // are read with one allDocs, and joined here. The large data of a line
      // (its uploaded file, the trace of an answer) are jIO attachments of the
      // line, which allDocs does not read: they are read for the lines of this
      // task only.
      return gadget.jio_allDocs({
        query: new ComplexQuery({
          operator: "OR",
          type: "complex",
          query_list: [
            "Artificial Task Line",
            "Artificial Task Execution Plan",
            "Artificial Task Execution Plan Line"
          ].map(function (portal_type) {
            return new SimpleQuery({key: "portal_type", type: "simple", value: portal_type});
          })
        }),
        select_list: ["portal_type", "parent_relative_url", "follow_up_relative_url", "text_content",
          "int_index", "response", "author_title", "date", "attachment_name"]
      })
        .push(function (result) {
          var row_list = result.data.rows || [],
            task_line_row_list = [],
            is_task_line_id = {},
            plan_id_by_task_line_id = {},
            step_row_list_by_plan_id = {},
            plan_json_by_task_line_id = {};
          row_list.forEach(function (row) {
            if (row.value.portal_type === "Artificial Task Line" &&
                row.value.parent_relative_url === document_id) {
              task_line_row_list.push(row);
              is_task_line_id[row.id] = true;
            }
          });
          task_line_row_list.sort(function (a, b) {
            return (a.value.int_index || 0) - (b.value.int_index || 0);
          });
          gadget.next_int_index = task_line_row_list.reduce(function (max_index, row) {
            return Math.max(max_index, row.value.int_index || 0);
          }, -1) + 1;

          row_list.forEach(function (row) {
            var task_line_id = row.value.follow_up_relative_url;
            if (!is_task_line_id.hasOwnProperty(task_line_id)) {
              return;
            }
            if (row.value.portal_type === "Artificial Task Execution Plan") {
              plan_id_by_task_line_id[task_line_id] = row.id;
              step_row_list_by_plan_id[row.id] = [];
            }
          });
          row_list.forEach(function (row) {
            if (row.value.portal_type === "Artificial Task Execution Plan Line" &&
                step_row_list_by_plan_id.hasOwnProperty(row.value.parent_relative_url)) {
              step_row_list_by_plan_id[row.value.parent_relative_url].push(row.value);
            }
          });

          Object.keys(plan_id_by_task_line_id).forEach(function (task_line_id) {
            var goal = "",
              step_list = step_row_list_by_plan_id[plan_id_by_task_line_id[task_line_id]]
                .sort(function (a, b) {
                  return (a.int_index || 0) - (b.int_index || 0);
                })
                .map(function (step_row) {
                  var step_data = {};
                  try {
                    step_data = JSON.parse(step_row.text_content || "{}");
                  } catch (ignore) {}
                  if (step_data.goal) {
                    goal = step_data.goal;
                  }
                  return { title: step_data.title, status: step_data.status, note: step_data.note };
                });
            if (step_list.length) {
              plan_json_by_task_line_id[task_line_id] = JSON.stringify({ goal: goal, step_list: step_list });
            }
          });
          return new RSVP.Queue(RSVP.all(task_line_row_list.map(function (row) {
            return RSVP.all([
              row.value.response ? gadget.getTaskLineAttachment(row.id, "trace", "text") : null,
              row.value.attachment_name ? gadget.getTaskLineAttachment(row.id, "file", "data_url") : null
            ]);
          })))
            .push(function (attachment_list) {
              return task_line_row_list.map(function (row, index) {
                return {
                  int_index: row.value.int_index || 0,
                  date: row.value.date || new Date().toISOString(),
                  text: row.value.text_content,
                  tool_message_list: attachment_list[index][0] || "[]",
                  response: row.value.response || false,
                  author_title: row.value.author_title || "",
                  execution_plan: plan_json_by_task_line_id[row.id] || "",
                  attachment_link: attachment_list[index][1],
                  attachment_name: row.value.attachment_name || null
                };
              });
            });
        });
    })
    // An attachment of a task line ("trace", "file") in the given format, or
    // null if the line has none.
    .declareMethod('getTaskLineAttachment', function (task_line_id, name, format) {
      return this.jio_getAttachment(task_line_id, name, {format: format})
        .push(undefined, function (error) {
          if (error && error.status_code === 404) {
            return null;
          }
          throw error;
        });
    })
    // The row of the Artificial Task Compaction of the task, or null.
    .declareMethod('findTaskCompactionRow', function (document_id) {
      return this.jio_allDocs({
        query: new ComplexQuery({
          operator: "AND",
          type: "complex",
          query_list: [
            new SimpleQuery({key: "portal_type", type: "simple", value: "Artificial Task Compaction"}),
            new SimpleQuery({key: "parent_relative_url", type: "simple", value: document_id})
          ]
        }),
        select_list: ["text_content", "int_index"],
        limit: [0, 1]
      })
        .push(function (result) {
          return (result.data.rows || [])[0] || null;
        });
    })
    // The summary of the older posts of the task, stored by
    // storeTaskCompaction: {summary, summarized_before_int_index}, or null. The
    // posts before summarized_before_int_index are replaced by the summary.
    .allowPublicAcquisition('getTaskCompaction', function (argument_list) {
      return this.findTaskCompactionRow(argument_list[0])
        .push(function (row) {
          if (!row || !row.value.text_content) {
            return null;
          }
          return {
            summary: row.value.text_content,
            summarized_before_int_index: row.value.int_index || 0
          };
        });
    })
    // One summary per task: updated if the task has one, created otherwise.
    .allowPublicAcquisition('storeTaskCompaction', function (argument_list) {
      var gadget = this,
        document_id = argument_list[0],
        compaction = argument_list[1],
        doc = {
          portal_type: 'Artificial Task Compaction',
          parent_relative_url: document_id,
          text_content: compaction.summary,
          int_index: compaction.summarized_before_int_index,
          date: new Date().toISOString()
        };
      return gadget.findTaskCompactionRow(document_id)
        .push(function (row) {
          if (row) {
            return gadget.jio_put(row.id, doc);
          }
          return gadget.jio_post(doc);
        });
    })
    .allowPublicAcquisition('getDefinedToolList', function () {
      var gadget = this;
      return gadget.jio_allDocs({
        query: new ComplexQuery({operator: "AND", type: "complex", query_list: [
          new SimpleQuery({key: "portal_type", type: "simple", value: "Web Script"}),
          new SimpleQuery({key: "harness_version_id", type: "simple", value: gadget.harness_version_id})
        ]}),
        select_list: ["reference", "description", "parameters", "text_content", "libraries", "enabled"]
      })
        .push(function (result) {
          return result.data.rows.filter(function (row) {
            return row.value.enabled !== false;
          }).map(function (row) {
            return {
              name: row.value.reference,
              description: row.value.description || "",
              parameters: JSON.parse(row.value.parameters || "{}"),
              code: row.value.text_content,
              libraries: row.value.libraries
            };
          });
        });
    })
    .allowPublicAcquisition('storeDefinedTool', function (argument_list) {
      var gadget = this,
        spec = argument_list[0];
      return gadget.jio_post({
        portal_type: 'Web Script',
        reference: spec.name,
        title: spec.name,
        enabled: true,
        date: new Date().toISOString(),
        description: spec.description || "",
        parameters: JSON.stringify(spec.parameters || {type: "object", properties: {}}, null, 2),
        text_content: spec.code,
        libraries: spec.libraries,
        harness_version_id: gadget.harness_version_id,
        harness_version: gadget.harness_version
      });
    })
    .allowPublicAcquisition('removeDefinedTool', function (argument_list) {
      var gadget = this,
        name = argument_list[0];
      return gadget.jio_allDocs({
        query: new ComplexQuery({
          operator: "AND",
          type: "complex",
          query_list: [
            new SimpleQuery({key: "portal_type", type: "simple", value: "Web Script"}),
            new SimpleQuery({key: "reference", type: "simple", value: name}),
            new SimpleQuery({key: "harness_version_id", type: "simple", value: gadget.harness_version_id})
          ]
        }),
        select_list: []
      })
        .push(function (result) {
          return RSVP.all((result.data.rows || []).map(function (row) {
            return gadget.jio_remove(row.id);
          }));
        });
    })
    .allowPublicAcquisition('postComment', function (argument_list) {
      var gadget = this,
        document_id = argument_list[0],
        form_data_json = argument_list[1],
        file = form_data_json.file,
        int_index = gadget.next_int_index || 0;
      gadget.next_int_index = int_index + 1;
      return gadget.jio_post({
        portal_type: 'Artificial Task Line',
        parent_relative_url: document_id,
        text_content: form_data_json.data,
        int_index: int_index,
        response: false,
        author_title: "",
        attachment_name: (file && file.url) ? file.file_name : "",
        date: new Date().toISOString()
      })
        .push(function (task_line_id) {
          if (file && file.url) {
            return gadget.jio_putAttachment(task_line_id, "file", jIO.util.dataURItoBlob(file.url));
          }
        });
    })
    .allowPublicAcquisition('requestProcessTask', function (argument_list) {
      var gadget = this,
        body = argument_list[1],
        settings = gadget.llm_settings,
        controller = new AbortController(),
        target,
        tool_definition_list,
        payload;

      if (!settings.apiKey || !settings.baseUrl) {
        throw new Error(
          "No LLM API key/base URL configured - open Setting from the panel first."
        );
      }
      target = settings.baseUrl.replace(/\/+$/, '') + "/" + settings.endpoint.replace(/^\/+/, '');
      tool_definition_list = JSON.parse(body.tool_definition_list);
      // A field set to undefined is left out of the JSON.
      payload = {
        model: settings.model,
        stream: true,
        stream_options: {include_usage: true},
        messages: JSON.parse(body.message_list),
        // Some servers reject an empty tools list.
        tools: tool_definition_list.length ? tool_definition_list : undefined,
        chat_template_kwargs: settings.thinking ? {enable_thinking: true, preserve_thinking: true} : undefined
      };

      return new RSVP.Promise(function (resolve, reject) {
        // When the request is sent, to time it.
        var start_time = Date.now();
        window.ChatToolCommon.proxyFetch(settings.proxy_server_url, target, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": "Bearer " + settings.apiKey
          },
          body: JSON.stringify(payload),
          signal: controller.signal
        })
          .then(function (response) {
            if (!response.ok) {
              return new RSVP.Queue(response.text())
                .push(function (text) {
                  var error = new Error("LLM " + response.status + " error: " + text.slice(0, 1000)),
                    // retry-after-ms, otherwise retry-after in seconds, or
                    // as a date.
                    retry_after_ms = Number(response.headers.get("retry-after-ms")) ||
                      Number(response.headers.get("retry-after")) * 1000 ||
                      Date.parse(response.headers.get("retry-after")) - Date.now();
                  // Kept on the error so the agent can wait as long as the
                  // server asks before retrying a 429 or 5xx.
                  error.status = response.status;
                  error.retry_after_ms = retry_after_ms > 0 ? retry_after_ms : undefined;
                  throw error;
                });
            }
            return consumeOpenAIStream(
              response,
              body.is_background ? undefined :
                function onDelta(partial) {
                  return gadget.agent_gadget.showStreamingDelta(partial);
                },
              start_time
            );
          })
          .then(resolve, function (error) {
            if (error.status) {
              return resolve({error: {
                message: error.message,
                status: error.status,
                retry_after_ms: error.retry_after_ms
              }});
            }
            reject(error);
          });
      }, function canceller() {
        controller.abort();
      });
    })
    .allowPublicAcquisition('getModelContextWindow', function () {
      var gadget = this,
        settings = gadget.llm_settings;
      // Fetched once per render: undefined = not fetched yet, null = unknown.
      if (gadget.model_context_window !== undefined) {
        return gadget.model_context_window;
      }
      if (!settings.apiKey || !settings.baseUrl || !settings.model) {
        return null;
      }
      return new RSVP.Queue()
        .push(function () {
          return window.ChatToolCommon.proxyFetch(settings.proxy_server_url,
            settings.baseUrl.replace(/\/+$/, '') + "/models", {headers: {"Authorization": "Bearer " + settings.apiKey}});
        })
        .push(function (response) {
          if (!response.ok) {
            return null;
          }
          return response.json();
        })
        .push(function (json) {
          var model_list = (json && json.data) || [],
            model_info,
            value,
            i;
          for (i = 0; i < model_list.length; i += 1) {
            if (model_list[i].id === settings.model) {
              model_info = model_list[i];
              value = parseInt(model_info.context_length || model_info.context_window ||
                model_info.max_model_len || model_info.max_context_length ||
                (model_info.top_provider && model_info.top_provider.context_length), 10);
              return value > 0 ? value : null;
            }
          }
          return null;
        })
        .push(undefined, function () {
          return null;
        })
        .push(function (context_window) {
          gadget.model_context_window = context_window;
          return context_window;
        });
    })
    .allowPublicAcquisition('storeTaskResult', function (argument_list) {
      var gadget = this,
        document_id = argument_list[0],
        body = argument_list[1],
        int_index = gadget.next_int_index || 0,
        task_line_id;
      gadget.next_int_index = int_index + 1;
      return gadget.jio_post({
        portal_type: 'Artificial Task Line',
        parent_relative_url: document_id,
        text_content: body.content,
        int_index: int_index,
        response: true,
        author_title: gadget.llm_settings.model || "Assistant",
        harness_version_id: gadget.harness_version_id,
        date: new Date().toISOString()
      })
        .push(function (id) {
          task_line_id = id;
          return gadget.jio_putAttachment(task_line_id, "trace",
            new Blob([body.tool_message_list || "[]"], {type: "application/json"}));
        })
        .push(function () {
          var plan = body.execution_plan ? JSON.parse(body.execution_plan) : null;
          if (!plan || !plan.step_list || !plan.step_list.length) {
            return;
          }
          return gadget.jio_post({
            portal_type: 'Artificial Task Execution Plan',
            follow_up_relative_url: task_line_id,
            date: new Date().toISOString()
          })
            .push(function (plan_id) {
              return RSVP.all(plan.step_list.map(function (step, index) {
                return gadget.jio_post({
                  portal_type: 'Artificial Task Execution Plan Line',
                  parent_relative_url: plan_id,
                  int_index: index,
                  text_content: JSON.stringify({
                    goal: plan.goal,
                    title: step.title,
                    status: step.status,
                    note: step.note
                  })
                });
              }));
            });
        })
        .push(function () {
          if (gadget.state.doc.state === 'started') {
            gadget.state.doc.state = 'stopped';
            return gadget.jio_put(document_id, gadget.state.doc);
          }
        });
    })

    .declareMethod('render', function (options) {
      var gadget = this;
      gadget.options = options;
      gadget.self_improvement_case_id_list = JSON.parse(options.doc.self_improvement_case_id_list || "[]");
      return new RSVP.Queue(RSVP.all([
        gadget.getSettingList(
          ["hateoas_url", "baseUrl", "apiKey", "model", "proxy_server_url", "endpoint", "mcp_server_list", "mcp_oauth_token_map",
            "thinking", "ask_tool_confirmation", "max_loop_count", "harness_version_id"]
        ),
        gadget.getUrlFor({command: 'history_previous'}),
        gadget.getUrlFor({command: 'selection_previous'}),
        gadget.getUrlFor({command: 'selection_next'})
      ]))
        .push(function (result_list) {
          var setting_list = result_list[0];
          gadget.harness_version_id = setting_list[11] || "";
          gadget.hateoas_url = setting_list[0];
          gadget.mcp_oauth_token_map = setting_list[7] ? JSON.parse(setting_list[7]) : {};
          gadget.llm_settings = {
            baseUrl: setting_list[1] || '',
            apiKey: setting_list[2] || '',
            model: setting_list[3] || '',
            proxy_server_url: setting_list[4] || '',
            endpoint: setting_list[5] || 'chat/completions',
            thinking: Boolean(setting_list[8])
          };
          gadget.ask_tool_confirmation = Boolean(setting_list[9]);
          gadget.max_loop_count = parseInt(setting_list[10], 10) || undefined;
          gadget.model_context_window = undefined;
          gadget.mcp_server_list = window.ChatMCP.parseServerListText(setting_list[6] || '').value || [];
          gadget.mcp_server_list.forEach(function (server_config) {
            var oauth_state = gadget.mcp_oauth_token_map[server_config.name];
            if (!server_config.token && oauth_state && oauth_state.access_token) {
              server_config.token = oauth_state.access_token;
            }
          });
          return RSVP.all([
            gadget.updateHeader({
              selection_url: result_list[1],
              previous_url: result_list[2],
              next_url: result_list[3],
              page_title: options.doc.title
            }),
            gadget.harness_version_id ? gadget.jio_get(gadget.harness_version_id) : {version: "default"}
          ]);
        })
        .push(function (result_list) {
          gadget.harness_version = result_list[1].version;
          return window.ChatHarnessVersion.ensureVersionFolder(gadget, gadget.harness_version_id);
        })
        .push(function () {
          gadget.agent_defer = RSVP.defer();
          gadget.declareAgent(options);
        });
    })

    .declareJob('declareAgent', function (options) {
      var gadget = this,
        agent_defer = gadget.agent_defer,
        element = window.document.createElement("div");
      element.className = "agent-frame";
      gadget.element.replaceChildren(element);
      return gadget.declareGadget((gadget.harness_version_id ? "../" + gadget.harness_version_id + "/" : "") +
        "gadget_officejs_harness_ai_agent.html", {scope: "gadget_agent", element: element, sandbox: "iframe"})
        .push(function () {
          var iframe = gadget.element.querySelector("iframe"),
            frame_document = iframe.contentWindow.document;
          frame_document.documentElement.style.height = "auto";
          frame_document.body.style.height = "auto";
          frame_document.body.style.overflow = "hidden";
          new iframe.contentWindow.ResizeObserver(function () {
            iframe.style.height = frame_document.documentElement.offsetHeight + "px";
          }).observe(frame_document.body);
          return gadget.changeState({
            jio_key: options.jio_key,
            doc: options.doc
          });
        })
        .push(function () {
          return gadget.getDeclaredGadget("gadget_agent");
        })
        .push(function (agent_gadget) {
          gadget.agent_gadget = agent_gadget;
          return agent_gadget.render({
            'chat_state': gadget.state.doc.state,
            'hateoas_url': gadget.hateoas_url,
            'jio_key': gadget.state.jio_key,
            'mcp_server_list': gadget.mcp_server_list,
            'proxy_server_url': gadget.llm_settings.proxy_server_url,
            'ask_tool_confirmation': gadget.ask_tool_confirmation,
            'max_loop_count': gadget.max_loop_count,
            'harness_version_id': gadget.harness_version_id,
            'self_improvement_case_id_list': gadget.self_improvement_case_id_list,
            'author_title': gadget.llm_settings.model,
            'disable_comment_poll': true,
            'editor_options': {
              editor: new window.URL('../app/gadget_editor.html', window.location.href).href,
              options: {
                value: "",
                key: "comment",
                portal_type: "Artificial Task Line",
                editable: true,
                editor: 'codemirror',
                maximize: true
              }
            }
          });
        })
        .push(function () {
          agent_defer.resolve(gadget.agent_gadget);
        }, function (error) {
          agent_defer.reject(error);
          throw error;
        });
    })

    .declareMethod('getAgent', function () {
      return this.agent_defer.promise;
    })

    .allowPublicAcquisition('refreshMcpServerAuth', function (argument_list) {
      var gadget = this,
        server_config = argument_list[0],
        oauth_state = gadget.mcp_oauth_token_map[server_config.name];
      return new RSVP.Queue(window.ChatMCPOAuth.refresh(oauth_state))
        .push(function (refreshed) {
          if (!refreshed) {
            return null;
          }
          gadget.mcp_oauth_token_map[server_config.name] = refreshed;
          return gadget.setSettingList({
            mcp_oauth_token_map: JSON.stringify(gadget.mcp_oauth_token_map)
          })
            .push(function () {
              return refreshed;
            });
        });
    });
}(window, rJS, RSVP, SimpleQuery, ComplexQuery));