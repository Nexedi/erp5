/*global window, rJS, RSVP, SimpleQuery, ComplexQuery */
/*jslint nomen: true, indent: 2, maxerr: 3 */
(function (window, rJS, RSVP, SimpleQuery, ComplexQuery) {
  "use strict";

  var DEFINED_TOOL_NAME_PATTERN = /^[a-zA-Z0-9_\-]{1,64}$/,
    NO_DEFINED_TOOL_PARAMETER = JSON.stringify({type: "object", properties: {}}, null, 2);

  function getDefinedToolParameters(content_dict) {
    return String(content_dict.parameters || "").trim() || NO_DEFINED_TOOL_PARAMETER;
  }

  function getDefinedToolParameterError(parameters) {
    var schema;
    try {
      schema = JSON.parse(parameters || "");
    } catch (error) {
      return "The parameters are not valid JSON: " + error.message;
    }
    if (!schema || typeof schema !== "object" || Array.isArray(schema)) {
      return "The parameters must be a JSON object (a JSON Schema).";
    }
    return null;
  }

  function getDefinedToolError(content_dict) {
    if (!DEFINED_TOOL_NAME_PATTERN.test(String(content_dict.title || "").trim())) {
      return "The name must be 1 to 64 letters, digits, \"_\" or \"-\".";
    }
    if (!String(content_dict.text_content || "").trim()) {
      return "The code is required.";
    }
    return getDefinedToolParameterError(getDefinedToolParameters(content_dict));
  }

  rJS(window)
    .declareAcquiredMethod("jio_get", "jio_get")
    .declareAcquiredMethod("jio_put", "jio_put")
    .declareAcquiredMethod("jio_allDocs", "jio_allDocs")
    .declareAcquiredMethod("getSettingList", "getSettingList")
    .declareAcquiredMethod("notifySubmitting", "notifySubmitting")
    .declareAcquiredMethod("notifySubmitted", "notifySubmitted")
    .declareMethod("handle_submit", function (argument_list, state, content_dict) {
      var gadget = this,
        jio_key = state.options.jio_key,
        name = String(content_dict.title || "").trim(),
        error_message = getDefinedToolError(content_dict),
        doc;
      if (error_message) {
        return gadget.notifySubmitted({message: error_message, status: "error"});
      }
      return gadget.notifySubmitting()
        .push(function () {
          return RSVP.all([gadget.jio_get(jio_key), gadget.getSettingList(["harness_version_id"])]);
        })
        .push(function (result_list) {
          doc = result_list[0];
          if (doc.hasOwnProperty("harness_version_id")) {
            return;
          }
          doc.harness_version_id = result_list[1][0] || "";
          doc.harness_version = "default";
          if (doc.harness_version_id) {
            return gadget.jio_get(doc.harness_version_id)
              .push(function (version) {
                doc.harness_version = version.version;
              });
          }
        })
        .push(function () {
          return gadget.jio_allDocs({
            query: new ComplexQuery({
              operator: "AND",
              type: "complex",
              query_list: [
                new SimpleQuery({key: "portal_type", type: "simple", value: "Web Script"}),
                new SimpleQuery({key: "reference", type: "simple", value: name}),
                new SimpleQuery({key: "harness_version_id", type: "simple", value: doc.harness_version_id})
              ]
            }),
            select_list: []
          });
        })
        .push(function (result) {
          if (result.data.rows.some(function (row) {
              return row.id !== jio_key;
            })) {
            return gadget.notifySubmitted({message: "Another tool of this version is named \"" + name + "\".",
              status: "error"});
          }
          doc.title = name;
          doc.reference = name;
          doc.enabled = content_dict.enabled === "on";
          doc.description = content_dict.description || "";
          doc.parameters = JSON.stringify(JSON.parse(getDefinedToolParameters(content_dict)), null, 2);
          doc.text_content = content_dict.text_content;
          return gadget.jio_put(jio_key, doc)
            .push(function () {
              return gadget.notifySubmitted({message: "Data Updated", status: "success"});
            });
        });
    });
}(window, rJS, RSVP, SimpleQuery, ComplexQuery));
