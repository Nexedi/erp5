/*global window, rJS, RSVP */
/*jslint nomen: true, indent: 2, maxerr: 3 */
(function (window, rJS, RSVP) {
  "use strict";

  var CHARS_PER_TOKEN = 3.5,
    COMPACT_TOKEN_BUDGET = 80000,
    KEEP_RECENT_TOKEN_BUDGET = 28000,
    CONTEXT_RESERVE_TOKENS = 16384,
    // An image costs about this many characters of context, whatever the
    // size of its base64 data URI.
    IMAGE_ESTIMATE_CHARS = 4800,
    CONTEXT_SUMMARY_PREFIX = window.ChatToolCommon.CONTEXT_SUMMARY_PREFIX,
    SUMMARY_FORMAT = "## Goal\n[What is the user trying to accomplish?]\n\n" +
      "## Constraints & Preferences\n- [Any constraints or requirements mentioned by the user, or \"(none)\"]\n\n" +
      "## Progress\n### Done\n- [Completed steps]\n\n### In Progress\n- [Current work]\n\n### Blocked\n- [Issues preventing progress, if any]\n\n" +
      "## Key Decisions\n- [Decision]: [Brief rationale]\n\n" +
      "## Next Steps\n1. [Ordered list of what should happen next]\n\n" +
      "## Critical Context\n- [Any data, identifiers, or exact values needed to continue, or \"(none)\"]\n\n" +
      "Keep each section concise. Preserve exact names, numbers, and error messages. Answer with the " +
      "summary only.",
    SUMMARIZATION_PROMPT = "Summarize the conversation given in <conversation> tags into a structured " +
      "checkpoint, that another instance of this agent will use to continue the task. Use this EXACT " +
      "format:\n\n" + SUMMARY_FORMAT,
    // Used when an earlier compaction already produced a summary: merge the
    // new messages into it instead of summarizing the summary again, which
    // would lose a little more detail at every compaction.
    UPDATE_SUMMARIZATION_PROMPT = "Update the summary given in <previous-summary> tags with the NEW " +
      "conversation messages given in <conversation> tags: keep all that is still relevant, move " +
      "finished work to Done, and add the new progress, decisions and context. Use this EXACT " +
      "format:\n\n" + SUMMARY_FORMAT;

  function truncateForSummary(text, max_chars) {
    if (text.length <= max_chars) {
      return text;
    }
    return text.slice(0, max_chars) + "\n[... " + (text.length - max_chars) + " more characters truncated]";
  }

  function estimateTokensForMessages(message_list) {
    var image_count = 0,
      text = JSON.stringify(message_list, function (key, value) {
        // A base64 image counts as IMAGE_ESTIMATE_CHARS, not as its length.
        if (value && value.type === "image_url" && value.image_url) {
          image_count += 1;
          return null;
        }
        return value;
      });
    return Math.ceil((text.length + image_count * IMAGE_ESTIMATE_CHARS) / CHARS_PER_TOKEN);
  }

  function messageContentToText(content) {
    if (typeof content === "string" || !content) {
      return content || "";
    }
    return content.map(function (part) {
      return part.type === "text" ? part.text : "[image attachment]";
    }).join("\n");
  }

  function serializeMessageListForSummary(message_list) {
    return message_list.map(function (message) {
      if (message.role === "assistant" && message.tool_calls && message.tool_calls.length) {
        return "Assistant: " + messageContentToText(message.content) + "\n" + message.tool_calls.map(function (tool_call) {
          return "  calls " + tool_call.function.name + "(" +
            truncateForSummary(tool_call.function.arguments || "", 2000) + ")";
        }).join("\n");
      }
      if (message.role === "tool") {
        return "Tool result [" + message.name + "]: " +
          truncateForSummary(messageContentToText(message.content), 2000);
      }
      return message.role + ": " + messageContentToText(message.content);
    }).join("\n\n");
  }

  function estimateContextTokens(last_usage_anchor, message_list) {
    if (last_usage_anchor && last_usage_anchor.message_count <= message_list.length) {
      return last_usage_anchor.prompt_tokens + estimateTokensForMessages(message_list.slice(last_usage_anchor.message_count));
    }
    return estimateTokensForMessages(message_list);
  }

  rJS(window)
    .declareAcquiredMethod("requestProcessTask", "requestProcessTask")
    .declareAcquiredMethod("getModelContextWindow", "getModelContextWindow")
    .declareAcquiredMethod("getTaskCompaction", "getTaskCompaction")
    .declareAcquiredMethod("storeTaskCompaction", "storeTaskCompaction")
    .declareAcquiredMethod("notifyContextNote", "notifyContextNote")

    .declareMethod('render', function (options) {
      this.jio_key = options.jio_key;
    })

    .declareMethod('getCompaction', function () {
      return this.getTaskCompaction(this.jio_key)
        .push(function (compaction) {
          if (!compaction) {
            return { message_list: [], summarized_before_int_index: 0 };
          }
          return {
            message_list: [{ role: "user", content: CONTEXT_SUMMARY_PREFIX + compaction.summary }],
            summarized_before_int_index: compaction.summarized_before_int_index
          };
        });
    })

    // load&compact&save summary if needed
    .declareMethod('storeCompaction', function (head_message_list, history) {
      var gadget = this;
      return gadget.compactMessageList(head_message_list.concat(history.message_list), {
        cut_index_list: history.cut_list.map(function (cut) {
          return cut.index + head_message_list.length;
        }),
        show_note: true
      })
        .push(function (compacted) {
          var loaded = { message_list: compacted.message_list, usage_totals: compacted.usage_totals };
          if (compacted.summary === undefined) {
            return loaded;
          }
          return gadget.storeTaskCompaction(gadget.jio_key, {
            summary: compacted.summary,
            summarized_before_int_index: history.cut_list.filter(function (cut) {
              return cut.index === compacted.cut_index - head_message_list.length;
            })[0].int_index
          })
            .push(function () {
              return loaded;
            });
        });
    })

    .declareMethod('compactMessageList', function (message_list, option_dict) {
      var gadget = this;
      option_dict = option_dict || {};

      return gadget.getModelContextWindow()
        .push(function (context_window) {
          var compact_token_budget = COMPACT_TOKEN_BUDGET,
            keep_recent_budget = KEEP_RECENT_TOKEN_BUDGET,
            summary_usage_totals = window.ChatToolCommon.createUsageTotals(),
            cut_index_list = option_dict.cut_index_list,
            leading_system_count = 0,
            cut_index,
            recent_token_count = 0,
            leading_system_message_list,
            old_message_list,
            recent_message_list,
            first_old_index,
            before_cut_index,
            after_cut_index,
            index,
            i,
            previous_summary = null,
            previous_cut_text_list = [],
            // After the summary, the texts cut in the summarized messages
            // (see read_cache): the model can still read them.
            cut_text_header = "\n\n## Cut texts\nThe full texts cut in the summarized messages, " +
              "readable with read_cache:\n";
          if (context_window) {
            compact_token_budget = context_window - Math.min(CONTEXT_RESERVE_TOKENS, Math.floor(context_window / 4));
            keep_recent_budget = Math.min(KEEP_RECENT_TOKEN_BUDGET, Math.floor(compact_token_budget * 0.35));
          }
          if (option_dict.keep_recent_override) {
            keep_recent_budget = option_dict.keep_recent_override;
            compact_token_budget = 0;
          }
          if (estimateContextTokens(option_dict.last_usage_anchor, message_list) < compact_token_budget) {
            return { message_list: message_list, usage_totals: summary_usage_totals };
          }
          while (leading_system_count < message_list.length &&
              message_list[leading_system_count].role === "system") {
            leading_system_count += 1;
          }

          cut_index = message_list.length;
          while (cut_index > leading_system_count && recent_token_count < keep_recent_budget) {
            cut_index -= 1;
            recent_token_count += estimateTokensForMessages([message_list[cut_index]]);
          }
          while (cut_index > leading_system_count &&
              message_list[cut_index].role === "tool") {
            cut_index -= 1;
          }
          if (cut_index_list) {
            // message_list = [system, question 1, its 79 tool calls,
            // results and answer, question 2 (index 81), ...] with
            // cut_index_list = [1, 81, 83, 84, 85] and cut_index = 45 (in
            // the tool calls of the first turn): 1 is first_old_index, so
            // nothing is before the cut, and the cut moves to 81. Messages 1
            // to 80 (the whole first turn) are summarized, and the messages
            // from question 2 are kept.
            first_old_index = leading_system_count;
            if (window.ChatToolCommon.isSummaryMessage(message_list[leading_system_count])) {
              first_old_index += 1;
            }
            before_cut_index = null;
            after_cut_index = null;
            for (i = 0; i < cut_index_list.length; i += 1) {
              index = cut_index_list[i];
              if (index > first_old_index) {
                if (index <= cut_index) {
                  before_cut_index = index;
                } else if (after_cut_index === null) {
                  after_cut_index = index;
                }
              }
            }
            cut_index = before_cut_index || after_cut_index || leading_system_count;
          }
          leading_system_message_list = message_list.slice(0, leading_system_count);
          old_message_list = message_list.slice(leading_system_count, cut_index);
          recent_message_list = message_list.slice(cut_index);

          if (old_message_list.length && window.ChatToolCommon.isSummaryMessage(old_message_list[0])) {
            previous_summary = old_message_list[0].content.slice(CONTEXT_SUMMARY_PREFIX.length);
            index = previous_summary.indexOf(cut_text_header);
            if (index !== -1) {
              previous_cut_text_list = previous_summary.slice(index + cut_text_header.length).split("\n");
              previous_summary = previous_summary.slice(0, index);
            }
            old_message_list = old_message_list.slice(1);
          }
          if (!old_message_list.length) {
            return { message_list: message_list, usage_totals: summary_usage_totals };
          }

          return new RSVP.Queue()
            .push(function () {
              if (option_dict.show_note) {
                return gadget.notifyContextNote({
                  role: "note",
                  name: window.ChatTrace.NOTE.COMPACT_HISTORY,
                  content: window.ChatTrace.COMPACTION_NOTE_PREFIX + " - summarizing " + old_message_list.length +
                    " older message(s) to free up context..."
                });
              }
            })
            .push(function () {
              return gadget.requestProcessTask(
                gadget.jio_key,
                {
                  message_list: JSON.stringify([
                    { role: "system", content: previous_summary !== null ? UPDATE_SUMMARIZATION_PROMPT : SUMMARIZATION_PROMPT },
                    { role: "user", content: (previous_summary !== null ?
                        "<previous-summary>\n" + previous_summary + "\n</previous-summary>\n\n" : "") +
                      "<conversation>\n" + serializeMessageListForSummary(old_message_list) + "\n</conversation>" }
                  ]),
                  tool_definition_list: JSON.stringify([]),
                  is_background: "1"
                }
              );
            })
            .push(function (result) {
              var cut_text_list, summary;
              if (result.usage) {
                summary_usage_totals = result.usage;
              }
              if (!result.content) {
                throw new Error("compactMessageList: empty summary");
              }

              if (result.finish_reason === "length") {
                throw new Error("compactMessageList: summary truncated");
              }
              cut_text_list = previous_cut_text_list;
              old_message_list.forEach(function (message) {
                if (message.cache_id) {
                  cut_text_list.push("- result of " + message.name + ": cache_id \"" + message.cache_id + "\"");
                }
                (message.tool_calls || []).forEach(function (tool_call) {
                  (tool_call.cache_id_list || []).forEach(function (cache_id) {
                    cut_text_list.push("- argument of a call of " + tool_call["function"].name +
                      ": cache_id \"" + cache_id + "\"");
                  });
                });
              });
              summary = result.content + (cut_text_list.length ?
                  cut_text_header + cut_text_list.slice(-50).join("\n") : "");
              return {
                message_list: leading_system_message_list.concat([{
                  role: "user",
                  content: CONTEXT_SUMMARY_PREFIX + summary
                }], recent_message_list),
                usage_totals: summary_usage_totals,
                summary: summary,
                cut_index: cut_index
              };
            })
            .push(undefined, function (e) {
              // Keep going with the full history, but say so: the next request
              // may then overflow the context.
              return new RSVP.Queue()
                .push(function () {
                  if (option_dict.show_note) {
                    return gadget.notifyContextNote({
                      role: "note",
                      name: window.ChatTrace.NOTE.COMPACT_HISTORY,
                      content: "Summarizing the older messages failed (" +
                        (e && e.message ? e.message : String(e)) + ") - continuing with the full history."
                    });
                  }
                })
                .push(function () {
                  return { message_list: message_list, usage_totals: summary_usage_totals };
                });
            });
        });
    });
}(window, rJS, RSVP));
