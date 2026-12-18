/*global window, rJS, RSVP */
/*jslint nomen: true, indent: 2, maxerr: 3 */
(function (window, rJS, RSVP) {
  "use strict";

  var RUN_MAX_COUNT = 6;

  rJS(window)
    .declareMethod('getDefinition', function () {
      return {
        name: "run_evaluation",
        executionMode: "sequential",
        allow_repeat: true,
        description: "Evaluate your own harness on the evaluation cases of this task. \"list_cases\" " +
          "returns the cases you can see (the hidden ones are only counted). \"run\" runs the cases of " +
          "case_id_list (all the cases of this task if empty), repeat times each. Without version_id, it runs the version in use. With version_id, " +
          "it compares that version (the candidate, see harness_version) with the version in use (the " +
          "baseline), alternating them. It returns the pass counts, the failed checks of the visible " +
          "cases, only the totals of the hidden cases and, for a comparison, a verdict: \"better\", " +
          "\"worse\", \"no measurable difference\" or \"not compared\". A run takes minutes: run only " +
          "the cases you need, with repeat 3 or more for a comparison. \"run\" can be called at most " +
          RUN_MAX_COUNT + " times in this task.",
        parameters: {
          type: "object",
          properties: {
            command: { type: "string", "enum": ["list_cases", "run"], description: "Default \"run\"." },
            case_id_list: { type: "array", items: { type: "string" }, description: "For \"run\": the case ids, among the cases of this task. All of them if empty." },
            repeat: { type: "integer", description: "For \"run\": how many times each case is run, 1 to 10. Default 1." },
            version_id: { type: "string", description: "For \"run\": the id of the version to compare with the version in use." }
          }
        }
      };
    })
    .declareMethod('render', function (options) {
      this.options = options;
    })
    .declareMethod('getEvaluator', function () {
      var gadget = this,
        element;
      if (gadget.evaluator) {
        return gadget.evaluator;
      }
      element = window.document.createElement("div");
      element.style.display = "none";
      gadget.element.appendChild(element);
      return gadget.declareGadget(new window.URL("gadget_officejs_harness_ai_evaluator.html", window.location.href).href,
        {scope: "evaluator", element: element})
        .push(function (evaluator) {
          gadget.evaluator = evaluator;
          return evaluator;
        });
    })
    .declareMethod('listCase', function () {
      var gadget = this;
      return gadget.getEvaluator()
        .push(function (evaluator) {
          return evaluator.getCaseList();
        })
        .push(function (case_list) {
          var task_case_list = case_list.map(function (case_item) {
              return case_item.eval_case;
            }).filter(function (eval_case) {
              return gadget.options.self_improvement_case_id_list.indexOf(eval_case.id) !== -1;
            }),
            visible_case_list = task_case_list.filter(function (eval_case) {
              return !eval_case.hidden_from_agent;
            });
          return {
            case_list: visible_case_list,
            hidden_case_count: task_case_list.length - visible_case_list.length
          };
        });
    })
    .declareMethod('runEvaluation', function (args) {
      var gadget = this,
        harness_version_id = gadget.options.harness_version_id || "",
        allowed_case_id_list = gadget.options.self_improvement_case_id_list,
        version_id = args.version_id || "",
        case_id_list = args.case_id_list && args.case_id_list.length ? args.case_id_list : allowed_case_id_list,
        evaluator;
      if (version_id && version_id === harness_version_id) {
        throw new Error("This version is the one in use: give another version to compare with it.");
      }
      if (case_id_list.some(function (case_id) {
          return allowed_case_id_list.indexOf(case_id) === -1;
        })) {
        throw new Error("Only the cases of this task can be run: see list_cases.");
      }
      if ((gadget.run_count || 0) >= RUN_MAX_COUNT) {
        throw new Error("\"run\" was already called " + RUN_MAX_COUNT + " times in this task: do not run " +
          "again, report the result of the last comparison.");
      }
      gadget.run_count = (gadget.run_count || 0) + 1;
      return gadget.getEvaluator()
        .push(function (result) {
          evaluator = result;
          return evaluator.runEvaluation(case_id_list, args.repeat || 1,
            version_id ? [harness_version_id, version_id] : undefined);
        })
        .push(function (run_result) {
          return evaluator.summarizeRunForAgent(run_result,
            version_id || undefined, harness_version_id);
        });
    })
    .declareMethod('execute', function (args) {
      var gadget = this,
        command = args.command || "run";
      return new RSVP.Queue()
        .push(function () {
          if (command === "list_cases") {
            return gadget.listCase();
          }
          if (command === "run") {
            return gadget.runEvaluation(args);
          }
          throw new Error("unknown command \"" + command + "\" - use \"list_cases\" or \"run\".");
        })
        .push(function (result) {
          return JSON.stringify(result, null, 1);
        }, function (error) {
          return "ERROR: " + (error && error.message ? error.message : String(error));
        });
    });
}(window, rJS, RSVP));
