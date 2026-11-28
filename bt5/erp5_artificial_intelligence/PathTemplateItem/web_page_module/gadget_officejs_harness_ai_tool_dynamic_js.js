/*global window, rJS, RSVP */
/*jslint nomen: true, indent: 2, maxerr: 3 */
(function (window, rJS, RSVP) {
  "use strict";

  rJS(window)
    .declareAcquiredMethod("runSandboxJob", "runSandboxJob")
    .declareMethod('setDefinition', function (definition) {
      this.definition = definition;
    })
    .declareMethod('getDefinition', function () {
      return this.definition;
    })
    .declareMethod('render', function () {
      return;
    })
    .declareMethod('execute', function (args) {
      var definition = this.definition;
      return this.runSandboxJob("js", { code: definition.code, args: args, libraries: definition.libraries })
        .push(function (result) {
          var parts = [];
          if (result.logs && result.logs.length) {
            parts.push("console:\n" + result.logs.join("\n"));
          }
          if (result.ok) {
            parts.push("result:\n" + (result.resultText || "(undefined)"));
          } else {
            parts.push("ERROR: " + result.error + (result.stack ? "\n" + result.stack : ""));
          }
          return parts.join("\n\n");
        });
    });
}(window, rJS, RSVP));
