/*global window, rJS */
/*jslint nomen: true, indent: 2, maxerr: 3 */
// The read_cache tool, and its cache: the full text of what is cut in what
// is sent to the model, readable with read_cache by its cache_id:
// - a tool result too long (limitToolOutput): "output_N", the last
//   TOOL_OUTPUT_KEEP_COUNT kept until the page is closed;
// - a long argument of a tool call of an earlier answer, in the history
//   (limitToolArgument): "argument_N", kept until the history is loaded again.
(function (window, rJS) {
  "use strict";

  // A tool result longer than this is cut: the model sees its start and its
  // end, and reads the rest with read_cache.
  var TOOL_OUTPUT_MAX_CHARS = 40000,
    // How many cut tool results are kept, the oldest are dropped.
    TOOL_OUTPUT_KEEP_COUNT = 20,
    // In the history sent to the model, a string argument of a tool call of
    // an earlier answer longer than HISTORY_ARGUMENT_MAX_CHARS (eg. the HTML
    // of visualisation, the code of run_javascript) is cut to its first
    // HISTORY_ARGUMENT_SHOWN_CHARS: the model reads the rest with
    // read_cache.
    HISTORY_ARGUMENT_MAX_CHARS = 1000,
    HISTORY_ARGUMENT_SHOWN_CHARS = 500;

  rJS(window)
    .declareMethod('getDefinition', function () {
      return {
        name: "read_cache",
        description: "Read an earlier tool result that was cut because it was too large: it says " +
          "\"[Output too large: ...]\" and gives a cache_id. The full results are kept " +
          "only until this page is closed or reloaded, and the oldest are dropped. Also " +
          "read a long argument of a tool call of an earlier answer, cut in the history: " +
          "it says \"[... cut: ...]\" and gives a cache_id. One " +
          "call returns at most " + window.ChatToolCommon.TEXT_WINDOW_CHARS +
          " chars: search with `pattern`, then read around the matches with min_chars, " +
          "instead of reading it all.",
        parameters: {
          type: "object",
          properties: {
            cache_id: { type: "string", description: "The cache_id given in the cut result, eg. \"output_1\"." },
            min_chars: { type: "integer", description: "Char offset to start reading from (default 0)." },
            max_chars: { type: "integer", description: "Char offset to stop at (default and maximum: min_chars + " +
              window.ChatToolCommon.TEXT_WINDOW_CHARS + ")." },
            pattern: { type: "string", description: "Search the whole result instead of reading it: a case-insensitive regular " +
              "expression. Returns each match with its char offset and " +
              window.ChatToolCommon.TEXT_SEARCH_CONTEXT_CHARS + " chars of context on each side, at most " +
              window.ChatToolCommon.TEXT_SEARCH_MAX_MATCHES +
              " matches. min_chars and max_chars are ignored." }
          },
          required: ["cache_id"]
        }
      };
    })
    .declareMethod('render', function () {
      // Full text of the cut tool results, by cache_id.
      this.text_dict = {};
      this.cache_id_list = [];
      this.output_count = 0;
    })
    // The messages of the history with the long string arguments of their
    // tool calls cut (see HISTORY_ARGUMENT_MAX_CHARS), their full value being
    // kept for execute until the history is loaded again. The stored trace
    // is not changed.
    .declareMethod('limitToolArgument', function (message_list) {
      var argument_dict = {},
        argument_count = 0;
      this.argument_dict = argument_dict;
      return message_list.map(function (message) {
        if (message.role !== "assistant" || !message.tool_calls) {
          return message;
        }
        return Object.assign({}, message, {tool_calls: message.tool_calls.map(function (tool_call) {
          var args = window.ChatToolCommon.parseToolCallArguments(tool_call["function"].arguments),
            is_cut = false;
          if (args === null) {
            return tool_call;
          }
          Object.keys(args).forEach(function (key) {
            var value = args[key],
              cache_id;
            if (typeof value === "string" && value.length > HISTORY_ARGUMENT_MAX_CHARS) {
              argument_count += 1;
              cache_id = "argument_" + argument_count;
              argument_dict[cache_id] = value;
              args[key] = value.slice(0, HISTORY_ARGUMENT_SHOWN_CHARS) + "\n[... cut: " + value.length +
                " chars in all. The full value is kept as cache_id \"" + cache_id + "\": call " +
                "read_cache to read or search it.]";
              is_cut = true;
            }
          });
          if (!is_cut) {
            return tool_call;
          }
          return Object.assign({}, tool_call, {
            "function": Object.assign({}, tool_call["function"], {arguments: JSON.stringify(args)})
          });
        })});
      });
    })
    // The content of a tool result as it is sent to the model: as is if it is
    // not longer than TOOL_OUTPUT_MAX_CHARS, otherwise its start and its end
    // with a notice, the full text being kept for execute.
    .declareMethod('limitToolOutput', function (content) {
      var gadget = this,
        half = TOOL_OUTPUT_MAX_CHARS / 2,
        cache_id;
      if (typeof content !== "string" || content.length <= TOOL_OUTPUT_MAX_CHARS) {
        return content;
      }
      gadget.output_count += 1;
      cache_id = "output_" + gadget.output_count;
      gadget.text_dict[cache_id] = content;
      gadget.cache_id_list.push(cache_id);
      if (gadget.cache_id_list.length > TOOL_OUTPUT_KEEP_COUNT) {
        delete gadget.text_dict[gadget.cache_id_list.shift()];
      }
      return "[Output too large: " + content.length + " chars, only the first and the last " +
        half + " are shown. The full output is kept as cache_id \"" + cache_id + "\": call " +
        "read_cache to read another part of it or to search it.]\n\n" +
        content.slice(0, half) + "\n\n[... " + (content.length - 2 * half) + " chars not shown ...]\n\n" +
        content.slice(content.length - half);
    })
    .declareMethod('execute', function (args) {
      var text = this.text_dict[args.cache_id];
      if (typeof text !== "string" && this.argument_dict) {
        text = this.argument_dict[args.cache_id];
      }
      if (typeof text !== "string") {
        return "ERROR: nothing is kept as \"" + args.cache_id + "\". Only the texts cut in " +
          "this page are kept, the oldest outputs are dropped: run the tool again if you need it.";
      }
      if (args.pattern) {
        return window.ChatToolCommon.searchText(text, args.pattern);
      }
      return window.ChatToolCommon.readTextWindow(text, args.min_chars, args.max_chars);
    });
}(window, rJS));
