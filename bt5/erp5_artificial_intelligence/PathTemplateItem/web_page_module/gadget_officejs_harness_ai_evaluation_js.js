/*global window, rJS, RSVP, domsugar */
/*jslint nomen: true, indent: 2, maxerr: 3 */
(function (window, rJS, RSVP, domsugar) {
  "use strict";

  function formatDelta(value, baseline_value, lower_is_better, digit_count) {
    var delta;
    if (baseline_value === undefined) {
      return null;
    }
    delta = value - baseline_value;
    if (!delta) {
      return null;
    }
    return domsugar("span", {
      "class": (delta < 0) === Boolean(lower_is_better) ? "eval-better" : "eval-worse",
      text: " (" + (delta > 0 ? "+" : "") + delta.toFixed(digit_count || 0) + ")"
    });
  }

  function compareCaseSummary(case_summary_dict, baseline_case_summary_dict) {
    var all_case_id_list = Object.keys(case_summary_dict),
      case_id_list = all_case_id_list.filter(function (case_id) {
        var baseline = baseline_case_summary_dict[case_id];
        return baseline && !case_summary_dict[case_id].blocked_count && !baseline.blocked_count;
      });
    function getMean(summary_dict, key) {
      return case_id_list.reduce(function (total, case_id) {
        return total + summary_dict[case_id][key];
      }, 0) / case_id_list.length;
    }
    if (!case_id_list.length) {
      return {case_count: 0, skipped_count: all_case_id_list.length};
    }
    return {
      case_count: case_id_list.length,
      skipped_count: all_case_id_list.length - case_id_list.length,
      pass_rate: getMean(case_summary_dict, "pass_rate"),
      baseline_pass_rate: getMean(baseline_case_summary_dict, "pass_rate"),
      total_tokens: getMean(case_summary_dict, "total_tokens"),
      baseline_total_tokens: getMean(baseline_case_summary_dict, "total_tokens")
    };
  }

  rJS(window)
    .declareAcquiredMethod("updateHeader", "updateHeader")
    .declareAcquiredMethod("getUrlFor", "getUrlFor")
    .declareAcquiredMethod("notifySubmitted", "notifySubmitted")
    .declareAcquiredMethod("getSettingList", "getSettingList")
    .declareAcquiredMethod("redirect", "redirect")

    .allowPublicAcquisition("notifyEvaluationProgress", function (argument_list) {
      var progress = argument_list[0];
      this.repeat = progress.repeat;
      if (progress.state === "running") {
        this.running_case_id = progress.case_id;
        return this.setCaseStatus(progress.case_id, "eval-running",
          "Running " + (progress.repeat_index + 1) + "/" + progress.repeat);
      }
      this.running_case_id = null;
      this.case_summary_dict[progress.case_id] = progress.case_summary;
      return this.showCaseStatus(progress.case_id, this.stop_requested);
    })

    .declareMethod("setCaseStatus", function (case_id, class_name, text) {
      domsugar(this.element.querySelector(".eval-case-table tr[data-case-id='" + case_id + "'] .eval-case-status"), [
        class_name ? domsugar("span", {"class": class_name, text: text}) : null
      ]);
    })

    // is_finished: the evaluation is over, so the runs not done will not be.
    .declareMethod("showCaseStatus", function (case_id, is_finished) {
      var summary = this.case_summary_dict[case_id];
      if (!summary) {
        return this.setCaseStatus(case_id, "eval-waiting", is_finished ? "Not run" : "Waiting");
      }
      if (summary.run_count < this.repeat) {
        return this.setCaseStatus(case_id, "eval-waiting",
          (is_finished ? "Stopped after " + summary.run_count : "Waiting " + (summary.run_count + 1)) +
            "/" + this.repeat + " (" + summary.pass_count + " passed)");
      }
      if (!summary.completed_count) {
        return this.setCaseStatus(case_id, "eval-flag", "Not finished " + summary.blocked_count + "/" +
          summary.run_count);
      }
      return this.setCaseStatus(case_id, summary.pass_count === summary.completed_count ? "eval-pass" : "eval-fail",
        (summary.pass_count === summary.completed_count ? "Passed " : "Failed ") + summary.pass_count + "/" +
          summary.completed_count + (summary.blocked_count ? " (" + summary.blocked_count + " not finished)" : ""));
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
          return gadget.updateHeader({page_title: "Evaluation"})
            .push(function () {
              return gadget.getDeclaredGadget("evaluator");
            })
            .push(function (evaluator) {
              gadget.evaluator = evaluator;
              return evaluator.getCaseList();
            })
            .push(function (case_list) {
              domsugar(gadget.element.querySelector(".eval-case-table tbody"),
                case_list.map(function (eval_case) {
                  return domsugar("tr", {"data-case-id": eval_case.id}, [
                    domsugar("td", [
                      domsugar("input", {type: "checkbox", name: "case", value: eval_case.id, checked: true})
                    ]),
                    domsugar("td", {text: eval_case.id}),
                    domsugar("td", {text: eval_case.title || ""}),
                    domsugar("td", {text: eval_case.check_description_list.join("; ")}),
                    domsugar("td", {"class": "eval-case-status"})
                  ]);
                }));
              return gadget.loadRunList();
            });
        });
    })

    .declareMethod("loadRunList", function (run_id) {
      var gadget = this;
      return gadget.evaluator.getRunList()
        .push(function (run_list) {
          var id_list = run_list.map(function (run) {
            return run.id;
          });
          if (!run_id) {
            run_id = id_list.indexOf(gadget.state.run_id) === -1 ? (id_list[0] || "") : gadget.state.run_id;
          }
          return gadget.changeState({
            run_list: JSON.stringify(run_list),
            run_id: run_id,
            baseline_id: id_list.indexOf(gadget.state.baseline_id) === -1 ? "" : gadget.state.baseline_id
          });
        });
    })

    .onStateChange(function (modification_dict) {
      var gadget = this,
        run_select = gadget.element.querySelector("select[name='run_id']"),
        baseline_select = gadget.element.querySelector("select[name='baseline_id']"),
        run_list = JSON.parse(gadget.state.run_list),
        run_report,
        baseline_report;

      function getOptionList() {
        return [domsugar("option", {value: "", text: ""})].concat(run_list.map(function (run) {
          return domsugar("option", {
            value: run.id,
            text: run.title + " - " + (run.model || "") + " - " +
              (run.pass_count || 0) + "/" + (run.run_count || 0) +
              (run.status === "done" ? "" : " (" + run.status + ")")
          });
        }));
      }

      if (modification_dict.hasOwnProperty("run_list")) {
        domsugar(run_select, getOptionList());
        domsugar(baseline_select, getOptionList());
      }
      run_select.value = gadget.state.run_id;
      baseline_select.value = gadget.state.baseline_id;

      return new RSVP.Queue(RSVP.all([
        gadget.evaluator.getRunReport(gadget.state.run_id),
        gadget.evaluator.getRunReport(gadget.state.baseline_id)
      ]))
        .push(function (report_list) {
          run_report = report_list[0];
          baseline_report = report_list[1];
          if (!run_report) {
            return [];
          }
          return RSVP.all(Object.keys(run_report.case_summary_dict).map(function (case_id) {
            return RSVP.all(run_report.case_summary_dict[case_id].task_id_list.map(function (task_id) {
              return gadget.getUrlFor({command: "display", options: {jio_key: task_id}});
            }));
          }));
        })
        .push(function (url_list_list) {
          var run_summary = run_report ? run_report.run_summary : null,
            comparison = run_report && baseline_report ?
                compareCaseSummary(run_report.case_summary_dict, baseline_report.case_summary_dict) : null;
          domsugar(gadget.element.querySelector(".eval-summary"), run_summary ? [
            domsugar("p", [
              "Model " + (run_report.model || "?") + ": " + run_summary.pass_count + "/" +
                run_summary.completed_count + " passed (" + Math.round(run_summary.pass_rate * 100) + "%)",
              run_summary.blocked_count ? domsugar("span", {
                "class": "eval-flag",
                text: ", " + run_summary.blocked_count + " not finished (timeout or LLM server error)"
              }) : null,
              ", " + run_summary.llm_call_count + " LLM calls, " + run_summary.total_tokens + " tokens",
              ", " + (run_summary.duration_ms / 1000).toFixed(0) + "s."
            ]),
            comparison ? domsugar("p", comparison.case_count ? [
              "Compared with the baseline on " + comparison.case_count + " case(s): pass rate " +
                Math.round(comparison.pass_rate * 100) + "%",
              formatDelta(Math.round(comparison.pass_rate * 100), Math.round(comparison.baseline_pass_rate * 100)),
              ", " + Math.round(comparison.total_tokens) + " tokens per run",
              formatDelta(Math.round(comparison.total_tokens), Math.round(comparison.baseline_total_tokens), true),
              comparison.skipped_count ? domsugar("span", {
                "class": "eval-flag",
                text: ", " + comparison.skipped_count + " case(s) not compared (not in the baseline or not finished)"
              }) : null
            ] : [
              domsugar("span", {
                "class": "eval-flag",
                text: "No case to compare with the baseline (not in the baseline or not finished)."
              })
            ]) : null
          ] : []);
          domsugar(gadget.element.querySelector(".eval-result-table tbody"), run_summary ?
              Object.keys(run_report.case_summary_dict).map(function (case_id, index) {
                var summary = run_report.case_summary_dict[case_id],
                  baseline = (baseline_report && baseline_report.case_summary_dict[case_id]) || {};
                function cell(key, digit_count, divisor) {
                  divisor = divisor || 1;
                  return domsugar("td", [
                    (summary[key] / divisor).toFixed(digit_count || 0),
                    formatDelta(summary[key] / divisor,
                      baseline[key] === undefined ? undefined : baseline[key] / divisor, true, digit_count)
                  ]);
                }
                return domsugar("tr", [
                  domsugar("td", {text: case_id}),
                  domsugar("td", [
                    domsugar("span", {
                      "class": summary.completed_count && summary.pass_count === summary.completed_count ?
                          "eval-pass" : "eval-fail",
                      text: summary.pass_count + "/" + summary.completed_count
                    }),
                    summary.pass_rate === null || baseline.pass_rate === null ? null :
                        formatDelta(summary.pass_rate, baseline.pass_rate, false, 2),
                    [
                      summary.blocked_count ? summary.blocked_count + " not finished" : null,
                      summary.flaky ? "flaky" : null,
                      summary.pass_rate === 1 && baseline.pass_rate === 1 ? "saturated" : null
                    ].filter(Boolean).map(function (flag) {
                      return domsugar("span", {"class": "eval-flag", text: " " + flag});
                    })
                  ]),
                  cell("llm_call_count", 1),
                  cell("total_tokens"),
                  cell("tool_call_count", 1),
                  cell("tool_error_count"),
                  cell("repeat_blocked_count"),
                  cell("retry_count"),
                  cell("duration_ms", 1, 1000),
                  domsugar("td", summary.failed_check_list.map(function (failed_check) {
                    return domsugar("div", {text: failed_check});
                  })),
                  domsugar("td", url_list_list[index].map(function (url, i) {
                    return domsugar("a", {href: url, text: "#" + (i + 1) + " "});
                  }))
                ]);
              }) : []);
        });
    })

    .declareMethod("stopEvaluation", function () {
      var gadget = this;
      gadget.stop_requested = true;
      gadget.element.querySelector("button[name='stop']").disabled = true;
      return gadget.evaluator.stop()
        .push(function () {
          return RSVP.all(gadget.case_id_list.filter(function (case_id) {
            return case_id !== gadget.running_case_id;
          }).map(function (case_id) {
            return gadget.showCaseStatus(case_id, true);
          }));
        })
        .push(function () {
          return gadget.notifySubmitted({
            message: gadget.running_case_id ?
                "Stopping: " + gadget.running_case_id + " is finished first, the next cases are not run" :
                "Stopping: the next cases are not run",
            status: "success"
          });
        });
    })

    .declareJob("runEvaluation", function () {
      var gadget = this,
        case_id_list = Array.prototype.map.call(
          gadget.element.querySelectorAll("input[name='case']:checked"),
          function (input) {
            return input.value;
          }
        ),
        run_id;

      if (!case_id_list.length) {
        return gadget.notifySubmitted({message: "Select at least one case", status: "error"});
      }
      gadget.case_summary_dict = {};
      gadget.case_id_list = case_id_list;
      gadget.running_case_id = null;
      gadget.stop_requested = false;
      gadget.repeat = undefined;
      return gadget.changeState({run_id: ""})
        .push(function () {
          return RSVP.all(Array.prototype.map.call(
            gadget.element.querySelectorAll(".eval-case-table tr[data-case-id]"),
            function (row) {
              var case_id = row.getAttribute("data-case-id");
              if (case_id_list.indexOf(case_id) === -1) {
                return gadget.setCaseStatus(case_id, null);
              }
              return gadget.showCaseStatus(case_id);
            }
          ));
        })
        .push(function () {
          gadget.element.querySelector("button[name='run']").disabled = true;
          gadget.element.querySelector("button[name='stop']").disabled = false;
          return gadget.evaluator.runEvaluation(case_id_list,
            gadget.element.querySelector("input[name='repeat']").value);
        })
        .push(function (result) {
          run_id = result.run_id;
        }, function (error) {
          return gadget.notifySubmitted({
            message: "Evaluation failed: " + (error && error.message ? error.message : String(error)),
            status: "error"
          });
        })
        .push(function () {
          return RSVP.all(case_id_list.map(function (case_id) {
            return gadget.showCaseStatus(case_id, true);
          }));
        })
        .push(function () {
          gadget.element.querySelector("button[name='run']").disabled = false;
          gadget.element.querySelector("button[name='stop']").disabled = true;
          return gadget.loadRunList(run_id);
        });
    })

    .onEvent("click", function (evt) {
      if (evt.target.name === "run") {
        return this.runEvaluation();
      }
      if (evt.target.name === "stop") {
        return this.stopEvaluation();
      }
    }, false, false)

    .onEvent("change", function (evt) {
      var gadget = this;
      if (evt.target.name === "select_all") {
        Array.prototype.forEach.call(gadget.element.querySelectorAll("input[name='case']"), function (input) {
          input.checked = evt.target.checked;
        });
        return;
      }
      if (evt.target.name === "run_id" || evt.target.name === "baseline_id") {
        return gadget.changeState({
          run_id: gadget.element.querySelector("select[name='run_id']").value,
          baseline_id: gadget.element.querySelector("select[name='baseline_id']").value
        });
      }
    }, false, false);
}(window, rJS, RSVP, domsugar));
