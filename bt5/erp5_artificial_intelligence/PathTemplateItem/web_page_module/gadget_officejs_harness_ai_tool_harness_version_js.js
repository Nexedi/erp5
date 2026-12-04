/*global window, rJS, RSVP, SimpleQuery */
/*jslint nomen: true, indent: 2, maxerr: 3 */
(function (window, rJS, RSVP, SimpleQuery) {
  "use strict";

  var READ_LINE_COUNT = 400,
    MATCH_MAX_COUNT = 100,
    GADGET_DESCRIPTION_DICT = {
      gadget_chat_ui: "the chat display: posts, answers, tool call traces and the editor",
      gadget_officejs_harness_ai_agent: "the agent: SYSTEM_PROMPT and the agent loop (LLM requests, " +
        "tool calls, retries, turn limit, cancel)",
      gadget_officejs_harness_ai_confirmation: "the dialog that asks the user to confirm a tool call",
      gadget_officejs_harness_ai_context_manager: "the compaction of the history when the context is too long",
      gadget_officejs_harness_ai_skill_manager: "the list of the skills given to load_skill",
      gadget_officejs_harness_ai_skill_create_html_report: "the skill create_html_report: its instructions",
      gadget_officejs_harness_ai_tool_manager: "declares the tools, checks the arguments of the tool calls, " +
        "runs them, limits repeated calls and asks for the confirmation",
      gadget_officejs_harness_ai_tool_dynamic: "runs the tools defined with define_tool",
      gadget_officejs_harness_ai_tool_common: "the functions shared by the agent and the tools: retries of " +
        "the LLM requests (which errors, how many times, how long to wait), repair and parse of the tool " +
        "call arguments, usage totals, search and read windows of long texts, the fetch through the proxy",
      gadget_officejs_harness_ai_tool_read_cache: "the tool read_cache and the cut of long tool outputs " +
        "and arguments"
    };

  function describeFile(file) {
    var name = file.replace(/\.(html|js)$/, "");
    if (file.endsWith(".html")) {
      return "the scripts and the sub-gadgets it loads";
    }
    return GADGET_DESCRIPTION_DICT[name] ||
      (name.indexOf("gadget_officejs_harness_ai_tool_") === 0 ?
          "the tool " + name.slice("gadget_officejs_harness_ai_tool_".length) +
          ": its definition (description, parameters) and code" : "");
  }

  rJS(window)
    .declareAcquiredMethod("jio_allDocs", "jio_allDocs")
    .declareAcquiredMethod("jio_get", "jio_get")
    .declareAcquiredMethod("jio_post", "jio_post")
    .declareAcquiredMethod("jio_put", "jio_put")
    .declareMethod('getDefinition', function () {
      return {
        name: "harness_version",
        executionMode: "sequential",
        allow_repeat: true,
        description: "Propose an improvement of your own harness (system prompt, tools, skills, agent " +
          "code: the html and js files) as a new version. The user reviews it and decides whether to " +
          "use it: you can not activate it. \"list\" returns the versions (the one in use, the files " +
          "each one changed) and the files a version can change. \"create\" creates a version from the " +
          "version in use, with a description of the change, and returns its id. \"read_file\" returns " +
          "lines of a file of a version (version_id empty: the built-in file), or with pattern the " +
          "numbered lines that match it. \"edit_file\" replaces " +
          "old_text, which must appear exactly once, by new_text in a file of a version you created. " +
          "\"write_file\" replaces the whole file. Then compare the version with the version in use " +
          "with run_evaluation.",
        parameters: {
          type: "object",
          properties: {
            command: { type: "string", "enum": ["list", "create", "read_file", "edit_file", "write_file"] },
            description: { type: "string", description: "For \"create\": what the version changes and why." },
            version_id: { type: "string", description: "For \"read_file\", \"edit_file\" and \"write_file\"." },
            file: { type: "string", description: "For \"read_file\", \"edit_file\" and \"write_file\": the file name, as given by \"list\"." },
            start_line: { type: "integer", description: "For \"read_file\": the first line, from 1. Default 1." },
            pattern: { type: "string", description: "For \"read_file\": a regular expression (case insensitive): only the lines that match it are returned, with their line numbers." },
            old_text: { type: "string", description: "For \"edit_file\": the exact text to replace." },
            new_text: { type: "string", description: "For \"edit_file\": the text to put instead." },
            text: { type: "string", description: "For \"write_file\": the whole new text of the file." }
          },
          required: ["command"]
        }
      };
    })
    .declareMethod('render', function (options) {
      this.options = options;
    })
    .declareMethod('readFile', function (version_id, file) {
      if (window.ChatHarnessVersion.getVersionFileList(/\.(html|js)$/).indexOf(file) === -1) {
        throw new Error("No such file: " + file);
      }
      return window.ChatHarnessVersion.readVersionFile(this, version_id, file);
    })
    .declareMethod('writeFile', function (version_id, file, text) {
      var gadget = this;
      if (!version_id || version_id === (gadget.options.harness_version_id || "")) {
        throw new Error("The version in use and the default can not be changed: create a version first.");
      }
      if (typeof text !== "string" || !text) {
        throw new Error("The text of the file is empty.");
      }
      return gadget.jio_get(version_id)
        .push(function (version) {
          if (version.source !== "agent") {
            throw new Error("Only a version created with harness_version can be changed.");
          }
          if (window.ChatHarnessVersion.getVersionFileList(/\.(html|js)$/).indexOf(file) === -1) {
            throw new Error("No such file: " + file);
          }
          return window.ChatHarnessVersion.setVersionFile(gadget, version_id, file, text);
        });
    })
    .declareMethod('execute', function (args) {
      var gadget = this;
      return new RSVP.Queue()
        .push(function () {
          if (args.command === "list") {
            return gadget.jio_allDocs({
              query: new SimpleQuery({key: "portal_type", type: "simple",
                value: window.ChatHarnessVersion.VERSION_PORTAL_TYPE}),
              select_list: ["version", "source", "description", "item_list"],
              sort_on: [["version", "descending"]]
            })
              .push(function (result) {
                return JSON.stringify({
                  in_use_id: gadget.options.harness_version_id || "",
                  version_list: result.data.rows.map(function (row) {
                    return {
                      id: row.id,
                      version: row.value.version,
                      source: row.value.source,
                      description: row.value.description,
                      changed_file_list: JSON.parse(row.value.item_list || "[]").map(function (item) {
                        return item.file;
                      })
                    };
                  }),
                  file_list: window.ChatHarnessVersion.getVersionFileList(/\.(html|js)$/).map(function (file) {
                    return {file: file, description: describeFile(file)};
                  })
                }, null, 1);
              });
          }
          if (args.command === "create") {
            return window.ChatHarnessVersion.createVersion(gadget, gadget.options.harness_version_id || "",
              args.description || "", "agent")
              .push(function (result) {
                return "Created version " + result.version + ", id \"" + result.id + "\".";
              });
          }
          if (args.command === "read_file") {
            return gadget.readFile(args.version_id || "", args.file)
              .push(function (text) {
                var line_list = text.split("\n"),
                  start_line = Math.max(parseInt(args.start_line, 10) || 1, 1),
                  end_line = Math.min(start_line + READ_LINE_COUNT - 1, line_list.length),
                  regexp,
                  match_list;
                if (!args.pattern) {
                  return "Lines " + start_line + " to " + end_line + " of " + line_list.length + ":\n" +
                    line_list.slice(start_line - 1, end_line).join("\n");
                }
                regexp = new RegExp(args.pattern, "i");
                match_list = line_list.map(function (line, index) {
                  return (index + 1) + ": " + (line.length > 300 ? line.slice(0, 300) + "..." : line);
                }).filter(function (numbered_line, index) {
                  return regexp.test(line_list[index]);
                });
                return match_list.length + " matching line(s) of " + line_list.length +
                  (match_list.length > MATCH_MAX_COUNT ? ", the first " + MATCH_MAX_COUNT + " shown" : "") + ":\n" +
                  match_list.slice(0, MATCH_MAX_COUNT).join("\n");
              });
          }
          if (args.command === "edit_file") {
            return gadget.readFile(args.version_id, args.file)
              .push(function (text) {
                var count = args.old_text ? text.split(args.old_text).length - 1 : 0;
                if (count !== 1) {
                  throw new Error("old_text must appear exactly once in the file, found " + count + " time(s).");
                }
                return gadget.writeFile(args.version_id, args.file,
                  text.replace(args.old_text, function () {
                    return args.new_text || "";
                  }));
              })
              .push(function () {
                return "Changed " + args.file + ".";
              });
          }
          if (args.command === "write_file") {
            return gadget.writeFile(args.version_id, args.file, args.text)
              .push(function () {
                return "Wrote " + args.file + ".";
              });
          }
          throw new Error("unknown command \"" + args.command + "\" - use \"list\", \"create\", " +
            "\"read_file\", \"edit_file\" or \"write_file\".");
        })
        .push(undefined, function (error) {
          return "ERROR: " + (error && error.message ? error.message : String(error));
        });
    });
}(window, rJS, RSVP, SimpleQuery));
