/*global window, RSVP, SimpleQuery, ComplexQuery, jIO, URL, Blob, navigator */
/*jslint nomen: true, indent: 2, maxerr: 3 */
(function (window, RSVP, SimpleQuery, ComplexQuery, jIO, URL, Blob, navigator) {
  "use strict";

  var VERSION_PORTAL_TYPE = "Artificial Harness Version",
    VERSION_FILE_LIST = ["domsugar.js", "gadget_chat_ui.css", "gadget_chat_ui.html", "gadget_chat_ui.js",
      "gadget_officejs_harness_ai_agent.html", "gadget_officejs_harness_ai_agent.js",
      "gadget_officejs_harness_ai_artificial_task_view.css", "gadget_officejs_harness_ai_artificial_task_view.html",
      "gadget_officejs_harness_ai_artificial_task_view.js", "gadget_officejs_harness_ai_confirmation.css",
      "gadget_officejs_harness_ai_confirmation.html", "gadget_officejs_harness_ai_confirmation.js",
      "gadget_officejs_harness_ai_context_manager.html", "gadget_officejs_harness_ai_context_manager.js",
      "gadget_officejs_harness_ai_evaluator.html", "gadget_officejs_harness_ai_evaluator.js",
      "gadget_officejs_harness_ai_mcp_client.js", "gadget_officejs_harness_ai_mcp_oauth.js",
      "gadget_officejs_harness_ai_skill_create_html_report.html",
      "gadget_officejs_harness_ai_skill_create_html_report.js", "gadget_officejs_harness_ai_skill_manager.html",
      "gadget_officejs_harness_ai_skill_manager.js", "gadget_officejs_harness_ai_tool_common.js",
      "gadget_officejs_harness_ai_tool_define_tool.html", "gadget_officejs_harness_ai_tool_define_tool.js",
      "gadget_officejs_harness_ai_tool_dynamic.html", "gadget_officejs_harness_ai_tool_dynamic.js",
      "gadget_officejs_harness_ai_tool_execution_plan.html", "gadget_officejs_harness_ai_tool_execution_plan.js",
      "gadget_officejs_harness_ai_tool_harness_version.html", "gadget_officejs_harness_ai_tool_harness_version.js",
      "gadget_officejs_harness_ai_tool_http_request.html", "gadget_officejs_harness_ai_tool_http_request.js",
      "gadget_officejs_harness_ai_tool_load_skill.html", "gadget_officejs_harness_ai_tool_load_skill.js",
      "gadget_officejs_harness_ai_tool_manager.html", "gadget_officejs_harness_ai_tool_manager.js",
      "gadget_officejs_harness_ai_tool_read_cache.html", "gadget_officejs_harness_ai_tool_read_cache.js",
      "gadget_officejs_harness_ai_tool_read_document.html", "gadget_officejs_harness_ai_tool_read_document.js",
      "gadget_officejs_harness_ai_tool_run_evaluation.html", "gadget_officejs_harness_ai_tool_run_evaluation.js",
      "gadget_officejs_harness_ai_tool_run_javascript.html", "gadget_officejs_harness_ai_tool_run_javascript.js",
      "gadget_officejs_harness_ai_tool_run_wasm.html", "gadget_officejs_harness_ai_tool_run_wasm.js",
      "gadget_officejs_harness_ai_tool_spawn_subagent.html", "gadget_officejs_harness_ai_tool_spawn_subagent.js",
      "gadget_officejs_harness_ai_tool_visualisation.css", "gadget_officejs_harness_ai_tool_visualisation.html",
      "gadget_officejs_harness_ai_tool_visualisation.js", "gadget_officejs_harness_ai_trace.js",
      "gadget_officejs_harness_ai_version.js", "marked.umd.js"],
    VERSION_CONTENT_TYPE_DICT = {html: "text/html", js: "application/javascript", css: "text/css"},
    VERSION_READ_ONLY_FILE_LIST = ["domsugar.js", "marked.umd.js",
      "gadget_chat_ui.css", "gadget_chat_ui.html",
      "gadget_chat_ui.js",
      "gadget_officejs_harness_ai_artificial_task_view.html", "gadget_officejs_harness_ai_artificial_task_view.js",
      "gadget_officejs_harness_ai_artificial_task_view.css",
      "gadget_officejs_harness_ai_evaluator.html", "gadget_officejs_harness_ai_evaluator.js",
      "gadget_officejs_harness_ai_trace.js",
      "gadget_officejs_harness_ai_mcp_client.js", "gadget_officejs_harness_ai_mcp_oauth.js",
      "gadget_officejs_harness_ai_version.js"];

  function fetchAppFile(file) {
    return new RSVP.Queue(jIO.util.ajax({url: new URL("../app/" + file, window.location.href).href, dataType: "text"}))
      .push(function (event) {
        return event.target.response;
      });
  }

  function getVersionFileList(pattern) {
    return VERSION_FILE_LIST.filter(function (file) {
      return VERSION_READ_ONLY_FILE_LIST.indexOf(file) === -1 && (!pattern || pattern.test(file));
    });
  }

  function getVersionFolder(version_id) {
    return new RSVP.Queue(RSVP.all([navigator.serviceWorker ? navigator.serviceWorker.getRegistration() : null]))
      .push(function (result_list) {
        var registration = result_list[0],
          url = new URL("../" + version_id + "/", window.location.href).href;
        if (!registration || url.indexOf(registration.scope) !== 0) {
          throw new Error("the application is not run by its service worker");
        }
        return {
          storage: jIO.createJIO({type: "indexeddb", database: "ojs_source_code"}),
          id: registration.scope,
          path: "./" + url.slice(registration.scope.length)
        };
      });
  }

  function storeVersionFileList(version_id, file_list, item_list) {
    var changed_text_by_file = {};
    item_list.forEach(function (item) {
      changed_text_by_file[item.file] = item.text;
    });
    return getVersionFolder(version_id)
      .push(function (folder) {
        return RSVP.all(file_list.map(function (file) {
          return new RSVP.Queue()
            .push(function () {
              if (changed_text_by_file.hasOwnProperty(file)) {
                return changed_text_by_file[file];
              }
              return fetchAppFile(file);
            })
            .push(function (text) {
              return folder.storage.putAttachment(folder.id, folder.path + file,
                new Blob([text], {type: VERSION_CONTENT_TYPE_DICT[file.split(".").pop()]}));
            });
        }));
      });
  }

  function removeVersionFolder(version_id) {
    return getVersionFolder(version_id)
      .push(function (folder) {
        return RSVP.all(VERSION_FILE_LIST.map(function (file) {
          return folder.storage.removeAttachment(folder.id, folder.path + file);
        }));
      });
  }

  function createVersion(gadget, base_id, description, source) {
    var base_version,
      version,
      version_id,
      item_list;
    return gadget.jio_allDocs({
      query: new SimpleQuery({key: "portal_type", type: "simple", value: VERSION_PORTAL_TYPE}),
      select_list: ["version", "item_list"]
    })
      .push(function (result) {
        var row_list = result.data.rows || [];
        base_version = row_list.filter(function (row) {
          return row.id === base_id;
        })[0];
        version = row_list.reduce(function (max_version, row) {
          return Math.max(max_version, row.value.version || 0);
        }, 0) + 1;
        item_list = base_version ? JSON.parse(base_version.value.item_list || "[]") : [];
        return gadget.jio_post({
          portal_type: VERSION_PORTAL_TYPE,
          version: version,
          date: new Date().toISOString(),
          source: source,
          base_id: base_id,
          description: "Based on " + (base_version ? base_version.value.version : "default") +
            (description ? ": " + description : ""),
          item_list: JSON.stringify(item_list)
        });
      })
      .push(function (id) {
        version_id = id;
        return storeVersionFileList(version_id, VERSION_FILE_LIST, item_list);
      })
      .push(function () {
        return gadget.jio_allDocs({
          query: new ComplexQuery({operator: "AND", type: "complex", query_list: [
            new SimpleQuery({key: "portal_type", type: "simple", value: "Web Script"}),
            new SimpleQuery({key: "harness_version_id", type: "simple", value: base_id})
          ]}),
          select_list: []
        });
      })
      .push(function (result) {
        return RSVP.all(result.data.rows.map(function (row) {
          return gadget.jio_get(row.id)
            .push(function (doc) {
              return gadget.jio_post(Object.assign(doc, {harness_version_id: version_id, harness_version: version}));
            });
        }));
      })
      .push(function () {
        return {id: version_id, version: version};
      });
  }

  function ensureVersionFolder(gadget, version_id) {
    if (!version_id) {
      return;
    }
    return getVersionFolder(version_id)
      .push(function (folder) {
        return RSVP.all(VERSION_FILE_LIST.map(function (file) {
          return new RSVP.Queue(RSVP.all([
            folder.storage.getAttachment(folder.id, folder.path + file, {format: "text"})
              .push(undefined, function (error) {
                if (error instanceof jIO.util.jIOError && error.status_code === 404) {
                  return null;
                }
                throw error;
              }),
            VERSION_READ_ONLY_FILE_LIST.indexOf(file) === -1 ? null : fetchAppFile(file)
          ]))
            .push(function (text_list) {
              if (text_list[0] === null || (text_list[1] !== null && text_list[1] !== text_list[0])) {
                return file;
              }
              return null;
            });
        }));
      })
      .push(function (file_list) {
        var missing_file_list = file_list.filter(Boolean);
        if (missing_file_list.length) {
          return gadget.jio_get(version_id)
            .push(function (version) {
              return storeVersionFileList(version_id, missing_file_list, JSON.parse(version.item_list || "[]"));
            });
        }
      });
  }

  function readVersionFile(gadget, version_id, file) {
    return new RSVP.Queue(RSVP.all([version_id ? gadget.jio_get(version_id) : {}]))
      .push(function (result_list) {
        var item = JSON.parse(result_list[0].item_list || "[]").filter(function (item) {
          return item.file === file;
        })[0];
        if (item) {
          return item.text;
        }
        return fetchAppFile(file);
      });
  }

  function setVersionFile(gadget, version_id, file, text) {
    var item_list = text === null ? [] : [{file: file, text: text}];
    return storeVersionFileList(version_id, [file], item_list)
      .push(function () {
        return gadget.jio_get(version_id);
      })
      .push(function (version) {
        version.item_list = JSON.stringify(JSON.parse(version.item_list || "[]").filter(function (item) {
          return item.file !== file;
        }).concat(item_list));
        return gadget.jio_put(version_id, version)
          .push(function () {
            return version.item_list;
          });
      });
  }

  window.ChatHarnessVersion = {
    VERSION_PORTAL_TYPE: VERSION_PORTAL_TYPE,
    getVersionFileList: getVersionFileList,
    createVersion: createVersion,
    removeVersionFolder: removeVersionFolder,
    ensureVersionFolder: ensureVersionFolder,
    readVersionFile: readVersionFile,
    setVersionFile: setVersionFile
  };
}(window, RSVP, SimpleQuery, ComplexQuery, jIO, URL, Blob, navigator));
