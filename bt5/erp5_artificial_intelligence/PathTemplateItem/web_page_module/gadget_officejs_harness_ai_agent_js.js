/*global window, rJS, RSVP, jIO, Blob */
/*jslint nomen: true, indent: 2, maxerr: 3 */
(function (window, rJS, RSVP, jIO, Blob) {
  "use strict";

  var SYSTEM_PROMPT = "This agent runs inside a web browser tab, not on a server or a local " +
      "machine. There is no filesystem, no shell and no OS process: paths like \"/home/...\" and " +
      "commands like \"ls\" or \"pip install\" do not exist here. You can act only through the tools " +
      "given in this conversation. The user reads your answer rendered as Markdown, where raw HTML is " +
      "shown as text: to show the user rendered HTML or SVG (a drawing, a chart...), call the visualisation tool. " +
      "The history of this conversation keeps the tool calls of your " +
      "earlier answers and their results. When it gets long, its oldest part is replaced by a summary.\n\n" +
      "Do not repeat a tool call with the same name and arguments: it " +
      "gives the same result. Change the arguments, use another tool, or report the problem.",
    DEFAULT_MAX_LOOP_COUNT = 500,
    // After a context overflow, the history is compacted to keep only this
    // many recent tokens.
    PANIC_KEEP_RECENT_TOKEN_BUDGET = 8000,
    TURN_LIMIT_PROMPT = "Turn limit reached: you can not call tools anymore. Give your final answer " +
      "now, with what you found so far, and say clearly what you could not find or verify.";

  // JSON.stringify replacer: cache_id and cache_id_list are for the agent
  // only (see read_cache), not sent to the LLM server.
  function removeCacheId(key, value) {
    return key === "cache_id" || key === "cache_id_list" ? undefined : value;
  }

  function requestProcessTask(gadget, jio_key, body) {
    return gadget.requestProcessTask(jio_key, body)
      .push(function (result) {
        var error;
        if (result.error) {
          error = new Error(result.error.message);
          error.status = result.error.status;
          error.retry_after_ms = result.error.retry_after_ms;
          throw error;
        }
        return result;
      });
  }

  rJS(window)
    .declareAcquiredMethod("notifySubmitted", "notifySubmitted")
    .declareAcquiredMethod("jio_putAttachment", "jio_putAttachment")
    .declareAcquiredMethod("requestProcessTask", "requestProcessTask")
    .declareAcquiredMethod("storeTaskResult", "storeTaskResult")

    .declareMethod('render', function (options) {
      var gadget = this;
      gadget.options = options;
      gadget.jio_key = options.jio_key;
      gadget.max_loop_count = Math.max(parseInt(options.max_loop_count, 10) || DEFAULT_MAX_LOOP_COUNT, 1);
      return new RSVP.Queue(RSVP.all([
          gadget.getDeclaredGadget('tool_manager'),
          gadget.getDeclaredGadget('skill_manager'),
          gadget.getDeclaredGadget('context_manager'),
          gadget.getDeclaredGadget("gadget_chat_ui")
        ]))
        .push(function (manager_list) {
          gadget.tool_manager = manager_list[0];
          gadget.skill_manager = manager_list[1];
          gadget.context_manager = manager_list[2];
          gadget.gadget_chat_ui = manager_list[3];
          return RSVP.all([
            gadget.tool_manager.render(options),
            gadget.skill_manager.render(options),
            gadget.context_manager.render(options)
          ]);
        })
        .push(function () {
          return gadget.gadget_chat_ui.render(Object.assign({}, options, {enable_cancel: true, enable_queue: true,
                                                                   enable_tool_result_dom: true}));
        })
        .push(function () {
          if (options.chat_state === 'started') {
            return gadget.processTask(gadget.max_loop_count);
          }
        });
    })
    // For the chat: what the tools show in a stored answer (eg. the iframe
    // of visualisation), from its trace.
    .allowPublicAcquisition('getToolResultDomList', function (argument_list) {
      return this.tool_manager.getToolResultDomList(argument_list[0]);
    })
    .allowPublicAcquisition('getSkillByName', function (argument_list) {
      return this.skill_manager.getSkillByName(argument_list[0]);
    })
    .allowPublicAcquisition('compactMessageList', function (argument_list) {
      return this.context_manager.compactMessageList(argument_list[0], argument_list[1]);
    })
    .allowPublicAcquisition('notifyContextNote', function (argument_list) {
      if (!this.tool_message_list) {
        return;
      }
      this.tool_message_list.push(argument_list[0]);
      return this.gadget_chat_ui.showMessage({
        tool_message_list: this.tool_message_list
      });
    })
    // For the sub-agents.
    .allowPublicAcquisition('requestProcessTask', function (argument_list) {
      return requestProcessTask(this, argument_list[0], Object.assign({}, argument_list[1], {
        message_list: JSON.stringify(JSON.parse(argument_list[1].message_list), removeCacheId)
      }));
    })
    .allowPublicAcquisition('jio_putAttachment', function (argument_list) {
      var gadget = this;
      if (!(argument_list[2] instanceof Blob)) {
        return gadget.jio_putAttachment.apply(gadget, argument_list);
      }
      return new RSVP.Queue(jIO.util.readBlobAsDataURL(argument_list[2]))
        .push(function (event) {
          return gadget.jio_putAttachment(argument_list[0], argument_list[1],
            {data_url: event.target.result}, argument_list[3]);
        });
    })
    .allowPublicAcquisition('notifyCommentPosted', function () {
      return this.processTask(this.max_loop_count);
    })
    .allowPublicAcquisition('notifyCancelRequested', function () {
      return this.cancelProcessing("Cancelled by user");
    })
    // Called by the tool manager as soon as each tool call is done.
    .allowPublicAcquisition('notifyToolResult', function (argument_list) {
      var gadget = this,
        client_tool_result = argument_list[0],
        message;
      gadget.tool_message_list.push({
        role: "tool",
        tool_call_id: client_tool_result.tool_call_id,
        name: client_tool_result.name,
        content: client_tool_result.content,
        sub_message_list: client_tool_result.message_list,
        displayed: client_tool_result.displayed,
        cache_id: client_tool_result.cache_id,
        full_content: client_tool_result.full_content,
        duration_ms: client_tool_result.duration_ms
      });
      message = {tool_message_list: gadget.tool_message_list};
      if (client_tool_result.execution_plan !== undefined) {
        message.execution_plan = client_tool_result.execution_plan;
      }
      // What the tool shows in the answer (eg. the iframe of the visualisation tool).
      if (client_tool_result.result_dom) {
        message.tool_result_dom = client_tool_result.result_dom;
      }
      return gadget.gadget_chat_ui.showMessage(message);
    })
    .declareMethod('cancelProcessing', function (reason) {
      var gadget = this,
        queue_loop = gadget.processing_queue,
        content;
      if (!queue_loop) {
        return;
      }
      gadget.processing_queue = null;
      queue_loop.cancel(reason);

      // Keep what the model already wrote, including the turn it was
      // streaming when the user cancelled.
      content = window.ChatTrace.joinAnswerText(gadget.answer_text_list, gadget.streaming_text);
      // Only show in the tool call trace only
      gadget.tool_message_list.push({
        role: "note",
        name: window.ChatTrace.NOTE.CANCELLED,
        content: reason
      });

      return gadget.tool_manager.getExecutionPlan()
        .push(function (execution_plan) {
          return RSVP.all([
            gadget.tool_manager.clean(),
            gadget.gadget_chat_ui.showMessage({ content: content, reasoning: "", tool_message_list: gadget.tool_message_list }),
            gadget.storeTaskResult(
              gadget.options.jio_key,
              {
                tool_message_list: JSON.stringify(gadget.tool_message_list),
                content: content,
                execution_plan: execution_plan ? JSON.stringify(execution_plan) : ""
              }
            )
          ]);
        })
        .push(function () {
          return gadget.gadget_chat_ui.cancelProcessing();
        })
        .push(function () {
          return gadget.notifySubmitted({message: 'Cancelled', status: "success"});
        });
    })
    // load&compact&save summary if needed
    .declareMethod('loadHistory', function () {
      var gadget = this;
      return new RSVP.Queue(RSVP.all([
        gadget.context_manager.getCompaction(),
        gadget.getSystemPromptList()
      ]))
        .push(function (result_list) {
          var compaction = result_list[0],
            head_message_list = result_list[1].concat(compaction.message_list);
          return gadget.gadget_chat_ui.getMessageList(compaction.summarized_before_int_index)
            .push(function (history) {
              return gadget.tool_manager.setExecutionPlan(history.execution_plan)
                .push(function () {
                  return [head_message_list, history];
                });
            });
        })
        .push(function (result_list) {
          var head_message_list = result_list[0],
            history = result_list[1];
          // The long arguments of the earlier tool calls (eg. the HTML of
          // visualisation) are cut, readable with read_cache.
          return gadget.tool_manager.limitToolArgument(history.message_list)
            .push(function (message_list) {
              return gadget.context_manager.storeCompaction(head_message_list, {
                message_list: message_list,
                cut_list: history.cut_list
              });
            });
        });
    })
    .declareMethod('getSystemPromptList', function () {
      var gadget = this;
      return gadget.skill_manager.formatSkillListForPrompt()
        .push(function (skill_list_text) {
          // One system message only: some servers reject several, or a
          // system message after the first one, or keep only the first.
          var content_list = [SYSTEM_PROMPT];
          if (skill_list_text) {
            content_list.push(skill_list_text);
          }
          return [{ role: "system", content: content_list.join("\n\n") }];
        });
    })
    .allowPublicAcquisition('getSystemPromptList', function () {
      return this.getSystemPromptList();
    })
    .declareMethod('appendPost', function (post) {
      return this.gadget_chat_ui.appendPost(post);
    })
    .declareMethod('showStreamingDelta', function (partial) {
      var gadget = this;
      gadget.streaming_text = partial.content;
      return gadget.gadget_chat_ui.showMessage({
        content: window.ChatTrace.joinAnswerText(gadget.answer_text_list, partial.content),
        reasoning: partial.reasoning,
        streaming: true,
        tool_message_list: gadget.tool_message_list || []
      });
    })
    .declareJob('processTask', function (max_loop_count) {
      return this.runTask(max_loop_count);
    })
    .declareMethod('runTask', function (max_loop_count) {
      var gadget = this,
        queue_loop = new RSVP.Queue(),
        // Usage of this task: its LLM calls, compactions, tool output
        // summaries and sub-agents.
        usage_totals = window.ChatToolCommon.createUsageTotals(),
        // The prompt_tokens reported by the server for the first
        // message_count messages of the last request, to estimate the
        // context size more precisely than from the characters only.
        last_usage_anchor = null;
      max_loop_count = max_loop_count || gadget.max_loop_count;
      gadget.tool_message_list = [];
      // use for all the llm answer
      gadget.answer_text_list = [];
      gadget.streaming_text = "";
      gadget.processing_queue = queue_loop;

      function loopError(e) {
        var content = window.ChatTrace.joinAnswerText(gadget.answer_text_list, "");
        gadget.processing_queue = null;
        // only put inside the trace, to not send back to llm
        gadget.tool_message_list.push(window.ChatTrace.createErrorNote(e));
        return gadget.tool_manager.getExecutionPlan()
          .push(function (execution_plan) {
            return RSVP.all([
              gadget.tool_manager.clean(),
              gadget.gadget_chat_ui.showMessage({ content: content, reasoning: "", tool_message_list: gadget.tool_message_list }),
              gadget.storeTaskResult(
                gadget.options.jio_key,
                {
                  tool_message_list: JSON.stringify(gadget.tool_message_list),
                  content: content,
                  execution_plan: execution_plan ? JSON.stringify(execution_plan) : ""
                }
              )
            ]);
          })
          .push(function () {
            // Unlike on cancel, the queued posts are kept, but not sent.
            return gadget.gadget_chat_ui.stopProcessing();
          })
          .push(function () {
            // Only once the processing is stopped, like on cancel.
            return gadget.notifySubmitted({message: 'Error', status: "error"});
          });
      }

      // reasoning: the reasoning of the final answer, kept in the trace like
      // the one of the turns with tool calls, with the timing and usage of
      // the last LLM request (final_result).
      function completeTask(final_content, reasoning, final_result) {
        var content = window.ChatTrace.joinAnswerText(gadget.answer_text_list, final_content);
        if (reasoning || final_result) {
          gadget.tool_message_list.push({
            role: "assistant",
            content: "",
            reasoning: reasoning,
            timing: final_result && final_result.timing,
            usage: final_result && final_result.usage
          });
        }
        gadget.tool_message_list.push(window.ChatTrace.createUsageTotalsNote(usage_totals));
        return gadget.tool_manager.getExecutionPlan()
          .push(function (execution_plan) {
            return RSVP.all([
              gadget.tool_manager.clean(),
              gadget.gadget_chat_ui.showMessage({ content: content, reasoning: "", tool_message_list: gadget.tool_message_list }),
              gadget.storeTaskResult(
                gadget.options.jio_key,
                {
                  tool_message_list: JSON.stringify(gadget.tool_message_list),
                  content: content,
                  execution_plan: execution_plan ? JSON.stringify(execution_plan) : ""
                }
              )
            ]);
          })
          .push(function () {
            return gadget.gadget_chat_ui.stopProcessing();
          })
          .push(function (queued_message_list) {
            if (queued_message_list.length) {
              return gadget.processTask(max_loop_count);
            }
            return gadget.notifySubmitted({message: 'Completed', status: "success"});
          });
      }

      function loop_call(loop_count, message_list, pending_tool_round, retry_count_dict) {
        var has_tool_call = Boolean(
            pending_tool_round && pending_tool_round.tool_calls && pending_tool_round.tool_calls.length
          );

        // report what it found, instead of losing all of its work.
        if (loop_count >= max_loop_count) {
          queue_loop
            .push(function () {
              if (has_tool_call) {
                return gadget.tool_manager.runToolCallList(pending_tool_round.tool_calls, message_list, {
                  turn_limit_reached: true
                });
              }
            })
            .push(function (tool_round) {
              if (tool_round) {
                message_list = message_list.concat(tool_round.message_list);
              }
              gadget.tool_message_list.push({
                role: "note",
                name: window.ChatTrace.NOTE.TURN_LIMIT,
                content: "Turn limit of " + max_loop_count + " reached - asking the model for a final answer without tools"
              });
              return gadget.gadget_chat_ui.showMessage({
                tool_message_list: gadget.tool_message_list
              })
                .push(function () {
                  return gadget.context_manager.compactMessageList(message_list.concat([
                    { role: "user", content: TURN_LIMIT_PROMPT }
                  ]), { last_usage_anchor: last_usage_anchor, show_note: true });
                });
            })
            .push(function (compacted) {
              window.ChatToolCommon.addUsageTotals(usage_totals, compacted.usage_totals);
              return requestProcessTask(
                gadget,
                gadget.jio_key,
                {
                  message_list: JSON.stringify(compacted.message_list, removeCacheId),
                  tool_definition_list: JSON.stringify([])
                }
              );
            })
            .push(function (result) {
              window.ChatToolCommon.addUsageTotals(usage_totals, result.usage);
              if (!result.content) {
                throw new Error("processTask: too many iterations");
              }
              return completeTask("[turn limit reached - partial answer]\n" + result.content, result.reasoning);
            })
            .push(undefined, loopError);
          return;
        }

        if (has_tool_call) {
          queue_loop
            .push(function () {
              return gadget.tool_manager.runToolCallList(pending_tool_round.tool_calls, message_list, {
                finish_reason: pending_tool_round.finish_reason,
                notify_tool_result: true
              });
            })
            .push(function (tool_round) {
              tool_round.usage_totals_list.forEach(function (tool_usage_totals) {
                window.ChatToolCommon.addUsageTotals(usage_totals, tool_usage_totals);
              });
              return loop_call(
                loop_count + 1,
                message_list.concat(tool_round.message_list),
                null,
                {}
              );
            })
            .push(undefined, loopError);
          return;
        }

        queue_loop
          .push(function () {
            return gadget.gadget_chat_ui.flushQueuedPostList();
          })
          .push(function (queued_message_list) {
            message_list = message_list.concat(queued_message_list);
            return gadget.context_manager.compactMessageList(message_list, {
              last_usage_anchor: last_usage_anchor,
              show_note: true
            });
          })
          .push(function (compacted) {
            window.ChatToolCommon.addUsageTotals(usage_totals, compacted.usage_totals);
            // The anchor counted the messages that were just summarized.
            if (compacted.message_list !== message_list) {
              last_usage_anchor = null;
            }
            message_list = compacted.message_list;
            return gadget.tool_manager.getToolDefinitionList(message_list);
          })
          .push(function (tool_definition_list) {
            return requestProcessTask(
              gadget,
              gadget.jio_key,
              {
                message_list: JSON.stringify(message_list, removeCacheId),
                tool_definition_list: JSON.stringify(tool_definition_list)
              }
            );
          })
          .push(function (result) {
            window.ChatToolCommon.addUsageTotals(usage_totals, result.usage);
            gadget.streaming_text = "";
            if (result.usage && result.usage.prompt_tokens) {
              last_usage_anchor = { prompt_tokens: result.usage.prompt_tokens, message_count: message_list.length };
            }
            if (result.tool_calls && result.tool_calls.length) {
              // The trace holds the messages of the model, like the one of
              // the server side harness (ArtificialTask_runHarnessAgent):
              // the tool calls with their arguments, then their results.
              // Its "note" messages are notes of the agent (retries,
              // compaction, usage...), not sent to the model.
              gadget.tool_message_list.push({
                role: "assistant",
                content: result.content,
                tool_calls: result.tool_calls,
                reasoning: result.reasoning,
                timing: result.timing,
                usage: result.usage
              });
              if (result.content && result.content.trim()) {
                gadget.answer_text_list.push(result.content.trim());
              }
              // The reasoning of this turn is now in the trace, with its
              // tool calls.
              return gadget.gadget_chat_ui.showMessage({reasoning: "", tool_message_list: gadget.tool_message_list })
                .push(function () {
                  return loop_call(
                    loop_count + 1,
                    message_list.concat([result.message]),
                    {tool_calls: result.tool_calls, finish_reason: result.finish_reason},
                    {}
                  );
                });
            }
            if (!result.content) {
              throw new Error("Empty response from LLM with no tool calls" +
                (result.finish_reason ? " (finish_reason: " + result.finish_reason + ")" : ""));
            }
            return completeTask(result.content, result.reasoning, result);
          })
          .push(undefined, function (e) {
            var retry_name = window.ChatToolCommon.getRetryName(e),
              retry_reason = retry_name === "network_error_retry" ?
                  " (the connection to the LLM server failed)" : "",
              retry_count,
              delay;
            // Counted by kind of error.
            retry_count_dict = retry_count_dict || {};
            retry_count = retry_count_dict[retry_name] || 0;
            if (!window.ChatToolCommon.isRetryAllowed(retry_name, retry_count)) {
              return loopError(e);
            }
            retry_count_dict[retry_name] = retry_count + 1;
            if (retry_name === "context_overflow_retry") {
              gadget.tool_message_list.push({
                role: "note",
                name: retry_name,
                content: e.message + " - the proactive estimate missed this, compacting harder and retrying"
              });
              return gadget.gadget_chat_ui.showMessage({
                tool_message_list: gadget.tool_message_list
              })
                .push(function () {
                  return gadget.context_manager.compactMessageList(message_list, {
                    keep_recent_override: PANIC_KEEP_RECENT_TOKEN_BUDGET,
                    show_note: true
                  });
                })
                .push(function (compacted) {
                  window.ChatToolCommon.addUsageTotals(usage_totals, compacted.usage_totals);
                  // Nothing left to compact: retrying would fail the same way.
                  if (compacted.message_list.length >= message_list.length) {
                    return loopError(e);
                  }
                  last_usage_anchor = null;
                  return loop_call(loop_count, compacted.message_list, pending_tool_round, retry_count_dict);
                });
            }
            delay = window.ChatToolCommon.getRetryDelay(e, retry_count);
            gadget.tool_message_list.push({
              role: "note",
              name: retry_name,
              content: e.message + retry_reason + " - retry " + (retry_count + 1) +
                (retry_name === "network_error_retry" ? "" : " of " + window.ChatToolCommon.MAX_RETRY_COUNT) +
                " in " + Math.round(delay / 1000) + "s"
            });
            return gadget.gadget_chat_ui.showMessage({
              tool_message_list: gadget.tool_message_list
            })
              .push(function () {
                return RSVP.delay(delay);
              })
              .push(function () {
                return loop_call(loop_count, message_list, pending_tool_round, retry_count_dict);
              });
          });
      }

      queue_loop
        .push(function () {
          return gadget.gadget_chat_ui.startProcessing();
        })
        .push(function () {
          return gadget.tool_manager.getMcpUnavailableList();
        })
        .push(function (mcp_unavailable_list) {
          // Shown in the trace, so that the user knows why MCP tools are
          // missing.
          mcp_unavailable_list.forEach(function (content) {
            gadget.tool_message_list.push({ role: "note", name: window.ChatTrace.NOTE.MCP_UNAVAILABLE, content: content });
          });
        })
        .push(function () {
          return gadget.notifySubmitted({message: 'Processing', status: "success"});
        })
        .push(function () {
          return gadget.loadHistory();
        })
        .push(function (loaded) {
          window.ChatToolCommon.addUsageTotals(usage_totals, loaded.usage_totals);
          return loop_call(0, loaded.message_list);
        });
      return new RSVP.Queue(queue_loop);
    });
}(window, rJS, RSVP, jIO, Blob));
