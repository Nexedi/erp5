/*global window, rJS, RSVP */
/*jslint nomen: true, indent: 2, maxerr: 3 */
// The read_cache tool: the full text of what is cut in what is sent to the
// model, readable with read_cache by its cache_id:
// - a tool result too long (limitToolOutput): "output_<random>", its full
//   text stored in the trace of the answer (full_content of its tool
//   message);
// - a long argument of a tool call of an earlier answer, in the history
//   (limitToolArgument): "argument_<tool call id>_<argument name>", its full
//   value being in the stored trace.
// So they can be read after the page is reloaded, or once the history is
// summarized.
(function (window, rJS, RSVP) {
  "use strict";

  // A tool result longer than this is cut: the model sees its start and its
  // end, and reads the rest with read_cache.
  var TOOL_OUTPUT_MAX_CHARS = 40000,
    // In the history sent to the model, a string argument of a tool call of
    // an earlier answer longer than HISTORY_ARGUMENT_MAX_CHARS (eg. the HTML
    // of visualisation, the code of run_javascript) is cut to its first
    // HISTORY_ARGUMENT_SHOWN_CHARS: the model reads the rest with
    // read_cache.
    HISTORY_ARGUMENT_MAX_CHARS = 1000,
    HISTORY_ARGUMENT_SHOWN_CHARS = 500,
    // At most this many cache_ids are listed when a cache_id is not found.
    LISTED_CACHE_ID_MAX_COUNT = 20;

  function getArgumentCacheId(tool_call_id, key) {
    return "argument_" + tool_call_id + "_" + key;
  }

  // The full text kept as cache_id in the stored traces of the task, or
  // undefined.
  function findInPostList(post_list, cache_id) {
    var i, j, k, trace, entry, tool_call, args, key;
    for (i = 0; i < post_list.length; i += 1) {
      trace = post_list[i].response ? JSON.parse(post_list[i].tool_message_list || "[]") : [];
      for (j = 0; j < trace.length; j += 1) {
        entry = trace[j];
        if (entry.role === "tool" && entry.cache_id === cache_id && typeof entry.full_content === "string") {
          return entry.full_content;
        }
        for (k = 0; entry.role === "assistant" && entry.tool_calls && k < entry.tool_calls.length; k += 1) {
          tool_call = entry.tool_calls[k];
          args = window.ChatToolCommon.parseToolCallArguments(tool_call["function"].arguments) || {};
          for (key in args) {
            if (args.hasOwnProperty(key) && typeof args[key] === "string" &&
                getArgumentCacheId(tool_call.id, key) === cache_id) {
              return args[key];
            }
          }
        }
      }
    }
  }

  // The cache_ids kept in the stored traces of the task, in their order.
  function listInPostList(post_list) {
    var cache_id_list = [];
    post_list.forEach(function (post) {
      var trace = post.response ? JSON.parse(post.tool_message_list || "[]") : [];
      trace.forEach(function (entry) {
        if (entry.role === "tool" && entry.cache_id && typeof entry.full_content === "string") {
          cache_id_list.push(entry.cache_id);
        }
        (entry.role === "assistant" && entry.tool_calls || []).forEach(function (tool_call) {
          var args = window.ChatToolCommon.parseToolCallArguments(tool_call["function"].arguments) || {};
          Object.keys(args).forEach(function (key) {
            if (typeof args[key] === "string" && args[key].length > HISTORY_ARGUMENT_MAX_CHARS) {
              cache_id_list.push(getArgumentCacheId(tool_call.id, key));
            }
          });
        });
      });
    });
    return cache_id_list;
  }

  rJS(window)
    .declareAcquiredMethod("getCommentPostList", "getCommentPostList")
    .declareMethod('getDefinition', function () {
      return {
        name: "read_cache",
        description: "Read an earlier tool result that was cut because it was too large: it says " +
          "\"[Output too large: ...]\" and gives a cache_id. Also " +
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
    .declareMethod('render', function (options) {
      this.jio_key = options && options.jio_key;
      // Full text of the tool results cut in this page, by cache_id: the
      // ones of an answer being written are not stored yet.
      this.text_dict = {};
    })
    // The messages of the history with the long string arguments of their
    // tool calls cut (see HISTORY_ARGUMENT_MAX_CHARS), with the cache_id_list
    // of each tool call cut. The stored trace is not changed.
    .declareMethod('limitToolArgument', function (message_list) {
      return message_list.map(function (message) {
        if (message.role !== "assistant" || !message.tool_calls) {
          return message;
        }
        return Object.assign({}, message, {tool_calls: message.tool_calls.map(function (tool_call) {
          var args = window.ChatToolCommon.parseToolCallArguments(tool_call["function"].arguments),
            cache_id_list = [];
          if (args === null) {
            return tool_call;
          }
          Object.keys(args).forEach(function (key) {
            var value = args[key],
              cache_id;
            if (typeof value === "string" && value.length > HISTORY_ARGUMENT_MAX_CHARS) {
              cache_id = getArgumentCacheId(tool_call.id, key);
              cache_id_list.push(cache_id);
              args[key] = value.slice(0, HISTORY_ARGUMENT_SHOWN_CHARS) + "\n[... cut: " + value.length +
                " chars in all. The full value is kept as cache_id \"" + cache_id + "\": call " +
                "read_cache to read or search it.]";
            }
          });
          if (!cache_id_list.length) {
            return tool_call;
          }
          return Object.assign({}, tool_call, {
            cache_id_list: cache_id_list,
            "function": Object.assign({}, tool_call["function"], {arguments: JSON.stringify(args)})
          });
        })});
      });
    })
    // {content}: the content of a tool result as it is sent to the model, as
    // is if it is not longer than TOOL_OUTPUT_MAX_CHARS. Otherwise its start
    // and its end with a notice, with the cache_id and the full_content to
    // store in the trace.
    .declareMethod('limitToolOutput', function (content) {
      var half = TOOL_OUTPUT_MAX_CHARS / 2,
        cache_id;
      if (typeof content !== "string" || content.length <= TOOL_OUTPUT_MAX_CHARS) {
        return {content: content};
      }
      cache_id = "output_" + Math.random().toString(36).slice(2, 12);
      this.text_dict[cache_id] = content;
      return {
        cache_id: cache_id,
        full_content: content,
        content: "[Output too large: " + content.length + " chars, only the first and the last " +
        half + " are shown. The full output is kept as cache_id \"" + cache_id + "\": call " +
        "read_cache to read another part of it or to search it.]\n\n" +
        content.slice(0, half) + "\n\n[... " + (content.length - 2 * half) + " chars not shown ...]\n\n" +
        content.slice(content.length - half)
      };
    })
    .declareMethod('execute', function (args) {
      var gadget = this,
        text = gadget.text_dict[args.cache_id],
        post_list = [];
      return new RSVP.Queue(typeof text === "string" ? text :
          gadget.getCommentPostList(gadget.jio_key)
            .push(function (result) {
              post_list = result;
              return findInPostList(post_list, args.cache_id);
            }))
        .push(function (text) {
          var cache_id_list;
          if (typeof text !== "string") {
            // The model may have mistyped a cache_id: give the right ones.
            cache_id_list = listInPostList(post_list).concat(Object.keys(gadget.text_dict))
              .filter(function (cache_id, index, list) {
                return list.indexOf(cache_id) === index;
              })
              .slice(-LISTED_CACHE_ID_MAX_COUNT);
            return "ERROR: nothing is kept as \"" + args.cache_id + "\"" + (cache_id_list.length ?
                ". The cache_ids kept in this task are: \"" + cache_id_list.join("\", \"") +
                  "\". Check that you copied the cache_id exactly, or run the tool again if you need it." :
                ": run the tool again if you need it.");
          }
          if (args.pattern) {
            return window.ChatToolCommon.searchText(text, args.pattern);
          }
          return window.ChatToolCommon.readTextWindow(text, args.min_chars, args.max_chars);
        });
    });
}(window, rJS, RSVP));
