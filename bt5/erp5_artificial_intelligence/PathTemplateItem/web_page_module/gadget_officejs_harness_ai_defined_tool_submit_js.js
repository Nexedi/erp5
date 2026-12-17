/*global window, rJS, RSVP, SimpleQuery, ComplexQuery */
/*jslint nomen: true, indent: 2, maxerr: 3 */
(function (window, rJS, RSVP, SimpleQuery, ComplexQuery) {
  "use strict";

  var TOOL_NAME_PATTERN = /^[a-zA-Z0-9_\-]{1,64}$/,
    NO_PARAMETER = JSON.stringify({type: "object", properties: {}}, null, 2);

  function getParameters(content_dict) {
    return String(content_dict.parameters || "").trim() || NO_PARAMETER;
  }

  function getParameterError(parameters) {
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

  function getError(content_dict) {
    if (!TOOL_NAME_PATTERN.test(String(content_dict.title || "").trim())) {
      return "The name must be 1 to 64 letters, digits, \"_\" or \"-\".";
    }
    if (!String(content_dict.text_content || "").trim()) {
      return "The code is required.";
    }
    return getParameterError(getParameters(content_dict));
  }

  rJS(window)
    .declareAcquiredMethod("jio_get", "jio_get")
    .declareAcquiredMethod("jio_put", "jio_put")
    .declareAcquiredMethod("jio_allDocs", "jio_allDocs")
    .declareAcquiredMethod("notifySubmitting", "notifySubmitting")
    .declareAcquiredMethod("notifySubmitted", "notifySubmitted")
    .declareMethod("handle_submit", function (argument_list, state, content_dict) {
      var gadget = this,
        jio_key = state.options.jio_key,
        name = String(content_dict.title || "").trim(),
        error_message = getError(content_dict);
      if (error_message) {
        return gadget.notifySubmitted({message: error_message, status: "error"});
      }
      return gadget.notifySubmitting()
        .push(function () {
          return gadget.jio_allDocs({
            query: new ComplexQuery({
              operator: "AND",
              type: "complex",
              query_list: [
                new SimpleQuery({key: "portal_type", type: "simple", value: "Web Script"}),
                new SimpleQuery({key: "reference", type: "simple", value: name})
              ]
            }),
            select_list: []
          });
        })
        .push(function (result) {
          if (result.data.rows.some(function (row) {
              return row.id !== jio_key;
            })) {
            return gadget.notifySubmitted({message: "Another tool is named \"" + name + "\".", status: "error"});
          }
          return gadget.jio_get(jio_key)
            .push(function (doc) {
              doc.title = name;
              doc.reference = name;
              doc.enabled = content_dict.enabled === "on";
              doc.description = content_dict.description || "";
              doc.parameters = JSON.stringify(JSON.parse(getParameters(content_dict)), null, 2);
              doc.text_content = content_dict.text_content;
              return gadget.jio_put(jio_key, doc);
            })
            .push(function () {
              return gadget.notifySubmitted({message: "Data Updated", status: "success"});
            });
        });
    });
}(window, rJS, RSVP, SimpleQuery, ComplexQuery));
