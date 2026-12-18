/*global window */
/*jslint nomen: true, indent: 2, maxerr: 3 */
(function (window) {
  "use strict";

  var NOTE = {
      CANCELLED: "cancelled",
      ERROR: "error",
      USAGE_TOTALS: "usage_totals",
      TURN_LIMIT: "turn_limit",
      COMPACT_HISTORY: "compact_history",
      MCP_UNAVAILABLE: "mcp_unavailable"
    },
    COMPACTION_NOTE_PREFIX = "Conversation getting long",
    REPEAT_BLOCKED_PATTERN = /^Not run: (you already made this exact call|the same call was repeated)/,
    TOOL_ERROR_PATTERN = /^(Error|ERROR)\b/;

  function joinAnswerText(answer_text_list, current_text) {
    return (answer_text_list || []).concat(current_text ? [current_text] : []).join("\n\n");
  }

  function getFinalAnswer(answer, trace) {
    var text_list = trace.filter(function (entry) {
        return entry.role === "assistant" && entry.tool_calls && entry.tool_calls.length &&
          typeof entry.content === "string" && entry.content.trim();
      }).map(function (entry) {
        return entry.content.trim();
      }),
      prefix = text_list.length ? joinAnswerText(text_list, "") + "\n\n" : "";
    return answer.indexOf(prefix) === 0 ? answer.slice(prefix.length) : answer;
  }

  function traceToMessageList(trace) {
    var message_list = [];
    trace.forEach(function (entry, index) {
      var next_index = index + 1;
      if (entry.role !== "assistant" || !entry.tool_calls || !entry.tool_calls.length) {
        return;
      }
      while (next_index < trace.length && trace[next_index].role !== "assistant") {
        next_index += 1;
      }
      message_list.push({
        role: "assistant",
        content: "",
        tool_calls: entry.tool_calls
      });
      entry.tool_calls.forEach(function (tool_call) {
        var result = trace.slice(index + 1, next_index).filter(function (message) {
          return message.role === "tool" && message.tool_call_id === tool_call.id;
        })[0];
        message_list.push({
          role: "tool",
          tool_call_id: tool_call.id,
          name: tool_call["function"].name,
          // Without a stored result (the task was cancelled or failed while
          // it ran, or it was not run at the turn limit), servers reject the
          // tool call: say it was not run.
          content: result ? result.content :
              "Not run: the task stopped before this tool call returned a result.",
          cache_id: result ? result.cache_id : undefined
        });
      });
    });
    return message_list;
  }

  function getErrorNote(trace) {
    var i;
    for (i = trace.length - 1; i >= 0; i -= 1) {
      if (trace[i].role === "note" && trace[i].name === NOTE.ERROR) {
        return trace[i];
      }
    }
    return null;
  }

  function createErrorNote(e) {
    var message = e && e.message ? e.message : String(e),
      stack = e && e.stack ? String(e.stack) : "";
    return {
      role: "note",
      name: NOTE.ERROR,
      content: "Error: " + (stack.indexOf(message) !== -1 ? stack :
          message + (stack ? "\n\n" + stack : ""))
    };
  }

  function createUsageTotalsNote(usage_totals) {
    return {
      role: "note",
      name: NOTE.USAGE_TOTALS,
      usage_totals: usage_totals,
      content: "Task usage: " + usage_totals.call_count + " LLM call(s), " +
        usage_totals.prompt_tokens + " prompt + " + usage_totals.completion_tokens +
        " completion = " + usage_totals.total_tokens + " token(s) total." +
        (usage_totals.cached_tokens ? " " + usage_totals.cached_tokens + " prompt token(s) read " +
          "from the cache." : "") +
        " LLM requests took " + (usage_totals.duration_ms / 1000).toFixed(1) + "s."
    };
  }

  function getToolCallList(message_list) {
    var tool_call_list = [];
    message_list.forEach(function (message) {
      (message.tool_calls || []).forEach(function (tool_call) {
        tool_call_list.push({
          name: tool_call["function"].name,
          arguments: tool_call["function"].arguments || "",
          args: window.ChatToolCommon.parseToolCallArguments(tool_call["function"].arguments || "{}") || {}
        });
      });
      if (message.sub_message_list) {
        tool_call_list = tool_call_list.concat(getToolCallList(message.sub_message_list));
      }
    });
    return tool_call_list;
  }

  // The metrics of a processing, from its trace (see the agent).
  function analyzeTrace(trace) {
    var metrics = {
        usage: window.ChatToolCommon.createUsageTotals(),
        tool_call_count: 0,
        tool_count_dict: {},
        tool_error_count: 0,
        repeat_blocked_count: 0,
        retry_count: 0,
        compaction_count: 0,
        turn_limit: false,
        error: null
      },
      assistant_usage = window.ChatToolCommon.createUsageTotals(),
      usage_totals = window.ChatToolCommon.createUsageTotals(),
      has_usage_totals = false;
    trace.forEach(function (entry) {
      var content = typeof entry.content === "string" ? entry.content : "";
      if (entry.role === "assistant") {
        if (entry.usage) {
          window.ChatToolCommon.addUsageTotals(assistant_usage, entry.usage);
        }
        (entry.tool_calls || []).forEach(function (tool_call) {
          var name = tool_call["function"].name;
          metrics.tool_call_count += 1;
          metrics.tool_count_dict[name] = (metrics.tool_count_dict[name] || 0) + 1;
        });
      } else if (entry.role === "tool") {
        if (REPEAT_BLOCKED_PATTERN.test(content)) {
          metrics.repeat_blocked_count += 1;
        } else if (TOOL_ERROR_PATTERN.test(content)) {
          metrics.tool_error_count += 1;
        }
      } else if (entry.role === "note") {
        if (/_retry$/.test(entry.name)) {
          metrics.retry_count += 1;
        } else if (entry.name === NOTE.COMPACT_HISTORY && content.indexOf(COMPACTION_NOTE_PREFIX) === 0) {
          metrics.compaction_count += 1;
        } else if (entry.name === NOTE.TURN_LIMIT) {
          metrics.turn_limit = true;
        } else if (entry.name === NOTE.ERROR) {
          metrics.error = content.split("\n")[0];
        } else if (entry.name === NOTE.USAGE_TOTALS && entry.usage_totals) {
          window.ChatToolCommon.addUsageTotals(usage_totals, entry.usage_totals);
          has_usage_totals = true;
        }
      }
    });
    // The usage totals of the task count the compactions and the
    // sub-agents too, but the agent writes them only when it completes.
    window.ChatToolCommon.addUsageTotals(metrics.usage, has_usage_totals ? usage_totals : assistant_usage);
    if (metrics.usage.call_count && !metrics.usage.total_tokens) {
      metrics.usage.prompt_tokens = null;
      metrics.usage.completion_tokens = null;
      metrics.usage.total_tokens = null;
      metrics.usage.cached_tokens = null;
    }
    return metrics;
  }

  window.ChatTrace = {
    NOTE: NOTE,
    COMPACTION_NOTE_PREFIX: COMPACTION_NOTE_PREFIX,
    joinAnswerText: joinAnswerText,
    getFinalAnswer: getFinalAnswer,
    traceToMessageList: traceToMessageList,
    getErrorNote: getErrorNote,
    createErrorNote: createErrorNote,
    createUsageTotalsNote: createUsageTotalsNote,
    getToolCallList: getToolCallList,
    analyzeTrace: analyzeTrace
  };
}(window));
