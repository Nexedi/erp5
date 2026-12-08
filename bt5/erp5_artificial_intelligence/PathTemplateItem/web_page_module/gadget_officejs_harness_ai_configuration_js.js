/*global window, rJS, RSVP, domsugar, SimpleQuery */
/*jslint nomen: true, indent: 2, maxerr: 3 */
(function (window, rJS, RSVP, domsugar, SimpleQuery) {
  "use strict";

  var VERSION_PORTAL_TYPE = "Artificial Harness Configuration",
    HARNESS_SETTING_LIST = ["max_loop_count", "thinking"];

  function parseItemList(version) {
    try {
      return JSON.parse(version.item_list || "[]");
    } catch (ignore) {
      return [];
    }
  }

  rJS(window)
    .declareAcquiredMethod("updateHeader", "updateHeader")
    .declareAcquiredMethod("getSettingList", "getSettingList")
    .declareAcquiredMethod("setSettingList", "setSettingList")
    .declareAcquiredMethod("redirect", "redirect")
    .declareAcquiredMethod("notifySubmitted", "notifySubmitted")
    .declareAcquiredMethod("jio_allDocs", "jio_allDocs")
    .declareAcquiredMethod("jio_post", "jio_post")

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
          return gadget.updateHeader({page_title: "Harness Configuration"})
            .push(function () {
              return gadget.loadVersionList();
            });
        });
    })

    .declareMethod("loadVersionList", function () {
      var gadget = this;
      return new RSVP.Queue(RSVP.all([
        gadget.jio_allDocs({
          query: new SimpleQuery({key: "portal_type", type: "simple", value: VERSION_PORTAL_TYPE}),
          select_list: ["version", "date", "source", "description", "item_list", "evaluation_run_id"],
          sort_on: [["version", "descending"]]
        }),
        gadget.getSettingList(["harness_configuration_id"])
      ]))
        .push(function (result_list) {
          return gadget.changeState({
            version_list: JSON.stringify((result_list[0].data.rows || []).map(function (row) {
              return Object.assign({id: row.id}, row.value);
            })),
            active_id: result_list[1][0] || ""
          });
        });
    })

    .onStateChange(function () {
      var gadget = this,
        version_list = JSON.parse(gadget.state.version_list),
        active_version = version_list.filter(function (version) {
          return version.id === gadget.state.active_id;
        })[0];

      domsugar(gadget.element.querySelector(".config-current"), [
        domsugar("p", {
          text: active_version ? "In use: version " + active_version.version + " - " +
              (active_version.description || "") : "In use: no improvement."
        })
      ]);

      domsugar(gadget.element.querySelector(".config-version-table tbody"), version_list.map(function (version) {
        return domsugar("tr", [
          domsugar("td", {text: "v" + version.version}),
          domsugar("td", {text: (version.date || "").slice(0, 16).replace("T", " ")}),
          domsugar("td", {text: version.source || ""}),
          domsugar("td", {text: version.description || ""}),
          domsugar("td", {text: String(parseItemList(version).length)}),
          domsugar("td", {text: version.evaluation_run_id || ""}),
          domsugar("td", [
            version.id === gadget.state.active_id ?
                domsugar("span", {"class": "eval-pass", text: "In use"}) :
                domsugar("button", {type: "button", name: "use", "data-id": version.id, text: "Use"})
          ])
        ]);
      }));

      domsugar(gadget.element.querySelector(".config-item-table tbody"),
        (active_version ? parseItemList(active_version) : []).map(function (item) {
          return domsugar("tr", [
            domsugar("td", [domsugar("input", {type: "checkbox", name: "item", value: item.id})]),
            domsugar("td", {text: item.kind}),
            domsugar("td", {text: item.target || ""}),
            domsugar("td", [domsugar("pre", {
              text: typeof item.value === "string" ? item.value : JSON.stringify(item.value, null, 2)
            })]),
            domsugar("td", {text: item.description || ""})
          ]);
        }));

      gadget.element.querySelector("button[name='reset']").disabled = !active_version;
      gadget.element.querySelector("button[name='remove_items']").disabled = !active_version;
    })

    .declareMethod("getActiveItemList", function () {
      var gadget = this,
        active_version = JSON.parse(gadget.state.version_list).filter(function (version) {
          return version.id === gadget.state.active_id;
        })[0];
      return active_version ? parseItemList(active_version) : [];
    })

    .declareMethod("useVersion", function (version_id) {
      var gadget = this;
      return gadget.setSettingList({harness_configuration_id: version_id})
        .push(function () {
          return gadget.loadVersionList();
        });
    })

    .declareMethod("createVersion", function (item_list, description) {
      var gadget = this,
        version_list = JSON.parse(gadget.state.version_list);
      return gadget.jio_post({
        portal_type: VERSION_PORTAL_TYPE,
        version: version_list.reduce(function (max_version, version) {
          return Math.max(max_version, version.version || 0);
        }, 0) + 1,
        date: new Date().toISOString(),
        source: "user",
        base_id: gadget.state.active_id,
        description: description,
        item_list: JSON.stringify(item_list)
      })
        .push(function (version_id) {
          return gadget.useVersion(version_id);
        });
    })

    .declareMethod("addItem", function () {
      var gadget = this,
        kind = gadget.element.querySelector("select[name='kind']").value,
        target = gadget.element.querySelector("input[name='target']").value.trim(),
        text = gadget.element.querySelector("textarea[name='value']").value.trim(),
        description = gadget.element.querySelector("input[name='item_description']").value.trim(),
        value;
      if (!text) {
        return gadget.notifySubmitted({message: "The value is empty", status: "error"});
      }
      if (kind === "system_prompt") {
        value = text;
        target = "";
      } else {
        try {
          value = JSON.parse(text);
        } catch (ignore) {
          return gadget.notifySubmitted({message: "The value must be JSON", status: "error"});
        }
        if (kind === "tool_definition" &&
            (!target || !value || typeof value !== "object" || typeof value.description !== "string")) {
          return gadget.notifySubmitted({
            message: "A tool definition needs the tool name as target, and a value like " +
              "{\"description\": \"...\", \"parameters\": {...}}",
            status: "error"
          });
        }
        if (kind === "setting" && HARNESS_SETTING_LIST.indexOf(target) === -1) {
          return gadget.notifySubmitted({
            message: "The target of a setting must be one of: " + HARNESS_SETTING_LIST.join(", "),
            status: "error"
          });
        }
      }
      return gadget.getActiveItemList()
        .push(function (item_list) {
          return gadget.createVersion(item_list.concat([{
            id: "i-" + Date.now().toString(36),
            kind: kind,
            target: target,
            value: value,
            description: description
          }]), "Add " + kind + (target ? " " + target : "") + (description ? ": " + description : ""));
        })
        .push(function () {
          gadget.element.querySelector("input[name='target']").value = "";
          gadget.element.querySelector("textarea[name='value']").value = "";
          gadget.element.querySelector("input[name='item_description']").value = "";
        });
    })

    .declareMethod("removeItems", function () {
      var gadget = this,
        removed_id_list = Array.prototype.map.call(
          gadget.element.querySelectorAll(".config-item-table input[name='item']:checked"),
          function (input) {
            return input.value;
          }
        );
      if (!removed_id_list.length) {
        return gadget.notifySubmitted({message: "Select the items to remove", status: "error"});
      }
      return gadget.getActiveItemList()
        .push(function (item_list) {
          return gadget.createVersion(item_list.filter(function (item) {
            return removed_id_list.indexOf(item.id) === -1;
          }), "Remove " + removed_id_list.join(", "));
        });
    })

    .onEvent("click", function (evt) {
      var gadget = this;
      if (evt.target.name === "use") {
        return gadget.useVersion(evt.target.getAttribute("data-id"));
      }
      if (evt.target.name === "reset") {
        return gadget.useVersion("");
      }
      if (evt.target.name === "add_item") {
        return gadget.addItem();
      }
      if (evt.target.name === "remove_items") {
        return gadget.removeItems();
      }
    }, false, false);
}(window, rJS, RSVP, domsugar, SimpleQuery));
