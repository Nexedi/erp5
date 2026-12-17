/*global window, rJS, RSVP, domsugar, SimpleQuery, ComplexQuery */
/*jslint nomen: true, indent: 2, maxerr: 3 */
(function (window, rJS, RSVP, domsugar, SimpleQuery, ComplexQuery) {
  "use strict";

  var VERSION_PORTAL_TYPE = window.ChatHarnessVersion.VERSION_PORTAL_TYPE,
    getVersionFileList = window.ChatHarnessVersion.getVersionFileList;

  function setItemListInVersionList(state, version_id, item_list) {
    return JSON.stringify(JSON.parse(state.version_list).map(function (version) {
      return version.id === version_id ? Object.assign({}, version, {item_list: item_list}) : version;
    }));
  }

  function renderDefinedToolCell(state, version_id) {
    return domsugar("td", JSON.parse(state.defined_tool_list).filter(function (tool) {
      return tool.version_id === version_id;
    }).map(function (tool) {
      return domsugar("div", {"class": "version-item"}, [
        domsugar("a", {href: tool.url, text: tool.name})
      ]);
    }));
  }

  rJS(window)
    .declareAcquiredMethod("updateHeader", "updateHeader")
    .declareAcquiredMethod("getUrlForList", "getUrlForList")
    .declareAcquiredMethod("getSettingList", "getSettingList")
    .declareAcquiredMethod("setSettingList", "setSettingList")
    .declareAcquiredMethod("redirect", "redirect")
    .declareAcquiredMethod("notifySubmitted", "notifySubmitted")
    .declareAcquiredMethod("jio_allDocs", "jio_allDocs")
    .declareAcquiredMethod("jio_post", "jio_post")
    .declareAcquiredMethod("jio_get", "jio_get")
    .declareAcquiredMethod("jio_put", "jio_put")
    .declareAcquiredMethod("jio_remove", "jio_remove")
    .allowPublicAcquisition("notifySubmit", function () {
      this.element.querySelector("button[name='save']").click();
    })

    .declareMethod("render", function () {
      var gadget = this,
        current_version = window.location.href.replace(window.location.hash, "");
      current_version = current_version.substr(
        current_version.indexOf(window.location.host) + window.location.host.length
      );
      return gadget.getSettingList(["migration_version", "app_configurator"])
        .push(function (setting_list) {
          if (setting_list[0] !== current_version) {
            return gadget.redirect({
              command: "display",
              options: {page: setting_list[1] || "ojs_configurator", auto_repair: true}
            });
          }
          return gadget.updateHeader({page_title: "Harness Versions"})
            .push(function () {
              domsugar(gadget.element.querySelector("select[name='file']"),
                [""].concat(getVersionFileList(/\.(html|js)$/)).map(function (file) {
                  return domsugar("option", {value: file, text: file});
                }));
              return gadget.loadVersionList();
            });
        });
    })

    .declareMethod("showFile", function () {
      var gadget = this,
        file = gadget.element.querySelector("select[name='file']").value;
      return new RSVP.Queue()
        .push(function () {
          var selected_version = JSON.parse(gadget.state.version_list).filter(function (version) {
            return version.id === gadget.state.selected_id;
          })[0];
          if (!file) {
            return "";
          }
          return window.ChatHarnessVersion.readVersionFile(gadget, selected_version ? selected_version.id : "", file)
            .push(undefined, function (error) {
              return gadget.notifySubmitted({message: error.message, status: "error"})
                .push(function () {
                  return "";
                });
            });
        })
        .push(function (text) {
          return gadget.getDeclaredGadget("value_editor")
            .push(function (editor) {
              return editor.render({value: text, editor: "codemirror", editable: true, key: "value",
                maximize: true});
            });
        });
    })

    .declareMethod("loadVersionList", function (selected_id) {
      var gadget = this,
        result_list;
      return new RSVP.Queue(RSVP.all([
        gadget.jio_allDocs({
          query: new SimpleQuery({key: "portal_type", type: "simple", value: VERSION_PORTAL_TYPE}),
          select_list: ["version", "date", "source", "description", "item_list"],
          sort_on: [["version", "descending"]]
        }),
        gadget.getSettingList(["harness_version_id"]),
        gadget.jio_allDocs({
          query: new SimpleQuery({key: "portal_type", type: "simple", value: "Web Script"}),
          select_list: ["reference", "harness_version_id"],
          sort_on: [["reference", "ascending"]]
        })
      ]))
        .push(function (all_result_list) {
          result_list = all_result_list;
          return gadget.getUrlForList(result_list[2].data.rows.map(function (row) {
            return {command: "push_history", options: {jio_key: row.id}};
          }));
        })
        .push(function (url_list) {
          var version_list = (result_list[0].data.rows || []).map(function (row) {
              return Object.assign({id: row.id}, row.value);
            }),
            active_id = result_list[1][0] || "";
          return gadget.changeState({
            version_list: JSON.stringify(version_list),
            defined_tool_list: JSON.stringify(result_list[2].data.rows.map(function (row, index) {
              return {version_id: row.value.harness_version_id, name: row.value.reference,
                url: url_list[index]};
            })),
            active_id: active_id,
            selected_id: selected_id === undefined ? active_id : selected_id
          });
        });
    })

    .onStateChange(function (modification_dict) {
      var gadget = this,
        version_list = JSON.parse(gadget.state.version_list),
        active_version = version_list.filter(function (version) {
          return version.id === gadget.state.active_id;
        })[0];

      if (modification_dict.hasOwnProperty("version_list") || modification_dict.hasOwnProperty("active_id") ||
          modification_dict.hasOwnProperty("defined_tool_list")) {
        domsugar(gadget.element.querySelector(".version-table tbody"), version_list.map(function (version) {
          return domsugar("tr", [
            domsugar("td", {text: String(version.version)}),
            domsugar("td", {text: (version.date || "").slice(0, 16).replace("T", " ")}),
            domsugar("td", {text: version.source || ""}),
            domsugar("td", {text: version.description || ""}),
            domsugar("td", JSON.parse(version.item_list || "[]").map(function (item) {
              return domsugar("div", {"class": "version-item", "data-file": item.file}, [
                domsugar("strong", {text: item.file}),
                domsugar("button", {
                  type: "submit",
                  name: "remove_item",
                  value: version.id,
                  "data-file": item.file,
                  title: "Restore the built-in file",
                  "class": "version-remove-item ui-btn-icon-notext ui-icon-trash-o"
                })
              ]);
            })),
            renderDefinedToolCell(gadget.state, version.id),
            domsugar("td", [
              version.id === gadget.state.active_id ?
                  domsugar("span", {"class": "eval-pass", text: "In use"}) :
                  domsugar("button", {type: "submit", name: "use", value: version.id, text: "Use"}),
              domsugar("button", {
                type: "submit",
                name: "remove_version",
                value: version.id,
                title: "Delete this version",
                "class": "version-remove-item ui-btn-icon-notext ui-icon-trash-o"
              })
            ])
          ]);
        }).concat([
          domsugar("tr", [
            domsugar("td", {text: "default"}),
            domsugar("td"),
            domsugar("td"),
            domsugar("td"),
            domsugar("td", {text: "Built-in, can not be changed"}),
            renderDefinedToolCell(gadget.state, ""),
            domsugar("td", [
              active_version ?
                  domsugar("button", {type: "submit", name: "use", value: "", text: "Use"}) :
                  domsugar("span", {"class": "eval-pass", text: "In use"})
            ])
          ])
        ]));

        domsugar(gadget.element.querySelector("select[name='version_id']"), [
          domsugar("option", {value: "", text: "default" + (active_version ? "" : " (in use)")})
        ].concat(version_list.map(function (version) {
          return domsugar("option", {
            value: version.id,
            text: version.version + (version.id === gadget.state.active_id ? " (in use)" : "")
          });
        })));
      }
      gadget.element.querySelector("select[name='version_id']").value = gadget.state.selected_id;
      gadget.element.querySelector("button[name='save']").disabled = !gadget.state.selected_id;
      gadget.element.querySelector("button[name='save']").value = gadget.state.selected_id;
      gadget.element.querySelector(".version-add-hint").textContent = gadget.state.selected_id ? "" :
          "The default can not be changed: click New version.";
      if (modification_dict.hasOwnProperty("selected_id")) {
        return gadget.showFile();
      }
    })

    .declareMethod("useVersion", function (version_id) {
      var gadget = this;
      return gadget.setSettingList({harness_version_id: version_id})
        .push(function () {
          return gadget.changeState({active_id: version_id});
        });
    })

    .declareMethod("removeVersion", function (version_id) {
      var gadget = this;
      return gadget.jio_remove(version_id)
        .push(function () {
          return window.ChatHarnessVersion.removeVersionFolder(version_id);
        })
        .push(function () {
          return gadget.jio_allDocs({
            query: new ComplexQuery({operator: "AND", type: "complex", query_list: [
              new SimpleQuery({key: "portal_type", type: "simple", value: "Web Script"}),
              new SimpleQuery({key: "harness_version_id", type: "simple", value: version_id})
            ]}),
            select_list: []
          });
        })
        .push(function (result) {
          return RSVP.all(result.data.rows.map(function (row) {
            return gadget.jio_remove(row.id);
          }));
        })
        .push(function () {
          if (version_id === gadget.state.active_id) {
            return gadget.setSettingList({harness_version_id: ""});
          }
        })
        .push(function () {
          return gadget.loadVersionList(version_id === gadget.state.selected_id ? undefined : gadget.state.selected_id);
        });
    })

    .declareMethod("newVersion", function () {
      var gadget = this;
      return window.ChatHarnessVersion.createVersion(gadget, gadget.state.active_id, "", "user")
        .push(function (result) {
          return gadget.loadVersionList(result.id)
            .push(function () {
              return gadget.notifySubmitted({message: "Version " + result.version + " created", status: "success"});
            });
        }, function (error) {
          return gadget.notifySubmitted({
            message: "Version not created: " + (error && error.message ? error.message : String(error)),
            status: "error"
          });
        });
    })

    .declareMethod("saveItem", function (version_id) {
      var gadget = this,
        file = gadget.element.querySelector("select[name='file']").value;
      if (!version_id) {
        return gadget.notifySubmitted({message: "The default can not be changed: click New version",
          status: "error"});
      }
      if (!file) {
        return gadget.notifySubmitted({message: "Choose a file", status: "error"});
      }
      return gadget.getDeclaredGadget("value_editor")
        .push(function (editor) {
          return editor.getContent();
        })
        .push(function (content) {
          var text = content.value;
          if (!text) {
            return gadget.notifySubmitted({message: "The file is empty", status: "error"});
          }
          return window.ChatHarnessVersion.setVersionFile(gadget, version_id, file, text)
            .push(function (item_list) {
              return gadget.changeState({version_list: setItemListInVersionList(gadget.state, version_id, item_list)});
            })
            .push(function () {
              return gadget.notifySubmitted({message: "Data Updated", status: "success"});
            }, function (error) {
              return gadget.notifySubmitted({
                message: "File not saved: " + (error && error.message ? error.message : String(error)),
                status: "error"
              });
            });
        });
    })

    .declareMethod("removeItem", function (version_id, file) {
      var gadget = this;
      return window.ChatHarnessVersion.setVersionFile(gadget, version_id, file, null)
        .push(function (item_list) {
          return gadget.changeState({version_list: setItemListInVersionList(gadget.state, version_id, item_list)});
        })
        .push(function () {
          return gadget.showFile();
        });
    })

    .onEvent("change", function (evt) {
      var gadget = this;
      if (evt.target.name === "file") {
        return gadget.showFile();
      }
      if (evt.target.name === "version_id") {
        return gadget.changeState({selected_id: evt.target.value});
      }
    }, false, false)

    .onEvent("submit", function (evt) {
      var gadget = this,
        button = evt.submitter;
      if (button.name === "use") {
        return gadget.useVersion(button.value);
      }
      if (button.name === "new_version") {
        return gadget.newVersion();
      }
      if (button.name === "save") {
        return gadget.saveItem(button.value);
      }
      if (button.name === "remove_version") {
        return gadget.removeVersion(button.value);
      }
      if (button.name === "remove_item") {
        return gadget.removeItem(button.value, button.getAttribute("data-file"));
      }
    }, false, true);
}(window, rJS, RSVP, domsugar, SimpleQuery, ComplexQuery));