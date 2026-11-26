/*global window, rJS, RSVP, SimpleQuery, ComplexQuery */
/*jslint nomen: true, indent: 2, maxerr: 3 */
(function (window, rJS, RSVP, SimpleQuery, ComplexQuery) {
  "use strict";

  var TOOL_NAME_PATTERN = /^[a-zA-Z0-9_\-]{1,64}$/;

  function getDefinitionError(text_content) {
    var definition;
    try {
      definition = JSON.parse(text_content || "");
    } catch (error) {
      return "The definition is not valid JSON: " + error.message;
    }
    if (!definition || typeof definition !== "object" || Array.isArray(definition)) {
      return "The definition must be a JSON object.";
    }
    if (typeof definition.code !== "string" || !definition.code.trim()) {
      return "The definition needs its \"code\".";
    }
    return null;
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
        error_message = TOOL_NAME_PATTERN.test(name) ? getDefinitionError(content_dict.text_content) :
            "The name must be 1 to 64 letters, digits, \"_\" or \"-\".";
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
              doc.text_content = JSON.stringify(JSON.parse(content_dict.text_content), null, 2);
              return gadget.jio_put(jio_key, doc);
            })
            .push(function () {
              return gadget.notifySubmitted({message: "Data Updated", status: "success"});
            });
        });
    });
}(window, rJS, RSVP, SimpleQuery, ComplexQuery));
