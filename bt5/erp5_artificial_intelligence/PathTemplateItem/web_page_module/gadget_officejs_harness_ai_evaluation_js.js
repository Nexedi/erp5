/*global window, document, rJS, RSVP */
/*jslint nomen: true, indent: 2, maxerr: 3 */
(function (window, document, rJS, RSVP) {
  "use strict";

  function createElement(tag, attribute_dict, child_list) {
    var element = document.createElement(tag);
    Object.keys(attribute_dict || {}).forEach(function (key) {
      if (key === "text") {
        element.textContent = attribute_dict[key];
      } else if (key === "className") {
        element.className = attribute_dict[key];
      } else {
        element.setAttribute(key, attribute_dict[key]);
      }
    });
    (child_list || []).forEach(function (child) {
      element.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
    });
    return element;
  }

  function replaceChildren(element, child_list) {
    while (element.firstChild) {
      element.removeChild(element.firstChild);
    }
    child_list.forEach(function (child) {
      element.appendChild(child);
    });
  }

  function formatDelta(value, baseline_value, lower_is_better, digit_count) {
    var delta = value - baseline_value;
    if (!delta) {
      return null;
    }
    return createElement("span", {
      className: (delta < 0) === Boolean(lower_is_better) ? "eval-better" : "eval-worse",
      text: " (" + (delta > 0 ? "+" : "") + delta.toFixed(digit_count || 0) + ")"
    });
  }

  function average(total, count) {
    return count ? total / count : 0;
  }

  rJS(window)
    .declareAcquiredMethod("updateHeader", "updateHeader")
    .declareAcquiredMethod("getUrlFor", "getUrlFor")
    .declareAcquiredMethod("notifySubmitted", "notifySubmitted")

    .allowPublicAcquisition("notifyEvaluationProgress", function (argument_list) {
      var progress = argument_list[0],
        status = this.case_status_dict[progress.case_id];
      if (progress.state === "running") {
        return this.setCaseStatus(progress.case_id, "eval-running",
          "Running " + (progress.repeat_index + 1) + "/" + progress.repeat);
      }
      status.done_count += 1;
      status.pass_count += progress.pass ? 1 : 0;
      if (progress.end_message !== "Completed" && status.end_message_list.indexOf(progress.end_message) === -1) {
        status.end_message_list.push(progress.end_message);
      }
      if (status.done_count < progress.repeat) {
        return this.setCaseStatus(progress.case_id, "eval-waiting",
          "Waiting " + (status.done_count + 1) + "/" + progress.repeat + " (" + status.pass_count + " passed)");
      }
      return this.setCaseStatus(progress.case_id,
        status.pass_count === status.done_count ? "eval-pass" : "eval-fail",
        (status.pass_count === status.done_count ? "Passed " : "Failed ") + status.pass_count + "/" +
          status.done_count + (status.end_message_list.length ? " (" + status.end_message_list.join(", ") + ")" : ""));
    })

    .declareMethod("setCaseStatus", function (case_id, class_name, text) {
      var cell = this.element.querySelector(".eval-case-table tr[data-case-id='" + case_id + "'] .eval-case-status");
      replaceChildren(cell, class_name ? [createElement("span", {className: class_name, text: text})] : []);
    })

    .declareMethod("render", function () {
      var gadget = this;
      return gadget.updateHeader({page_title: "Evaluation"})
        .push(function () {
          return gadget.getDeclaredGadget("evaluator");
        })
        .push(function (evaluator) {
          gadget.evaluator = evaluator;
          return evaluator.getCaseList();
        })
        .push(function (case_list) {
          replaceChildren(gadget.element.querySelector(".eval-case-table tbody"),
            case_list.map(function (eval_case) {
              return createElement("tr", {"data-case-id": eval_case.id}, [
                createElement("td", {}, [
                  createElement("input", {type: "checkbox", name: "case", value: eval_case.id, checked: "checked"})
                ]),
                createElement("td", {text: eval_case.id}),
                createElement("td", {text: eval_case.title || ""}),
                createElement("td", {text: eval_case.check_description_list.join("; ")}),
                createElement("td", {className: "eval-case-status"})
              ]);
            }));
          return gadget.refreshRunList();
        });
    })

    .declareMethod("refreshRunList", function (selected_run_id) {
      var gadget = this;
      return gadget.evaluator.getRunList()
        .push(function (run_list) {
          var run_select = gadget.element.querySelector("select[name='run_id']"),
            baseline_select = gadget.element.querySelector("select[name='baseline_id']"),
            previous_baseline_id = baseline_select.value;
          function getOption(run) {
            return createElement("option", {
              value: run.id,
              text: run.title + " - " + (run.model || "") + " - " +
                (run.pass_count || 0) + "/" + (run.run_count || 0) +
                (run.status === "done" ? "" : " (" + run.status + ")")
            });
          }
          replaceChildren(run_select, run_list.map(getOption));
          replaceChildren(baseline_select, [createElement("option", {value: "", text: "(none)"})]
            .concat(run_list.map(getOption)));
          if (selected_run_id) {
            run_select.value = selected_run_id;
          }
          baseline_select.value = previous_baseline_id;
          return gadget.showRun();
        });
    })

    .declareMethod("showRun", function () {
      var gadget = this,
        evaluator = gadget.evaluator,
        run_id = gadget.element.querySelector("select[name='run_id']").value,
        baseline_id = gadget.element.querySelector("select[name='baseline_id']").value,
        run_result,
        baseline_result;
      return new RSVP.Queue(RSVP.all([
        evaluator.getRunResult(run_id),
        evaluator.getRunResult(baseline_id)
      ]))
        .push(function (result_list) {
          run_result = result_list[0];
          baseline_result = result_list[1];
          if (!run_result) {
            return null;
          }
          return RSVP.all([
            evaluator.summarizeByCase(run_result.case_result_list),
            evaluator.summarizeRun(run_result.case_result_list),
            baseline_result ? evaluator.summarizeByCase(baseline_result.case_result_list) : [],
            baseline_result ? evaluator.summarizeRun(baseline_result.case_result_list) : null
          ]);
        })
        .push(function (summary_result_list) {
          var summary_list,
            run_summary,
            baseline_summary,
            baseline_summary_dict = {};
          if (!summary_result_list) {
            replaceChildren(gadget.element.querySelector(".eval-summary"), []);
            replaceChildren(gadget.element.querySelector(".eval-result-table tbody"), []);
            return;
          }
          summary_list = summary_result_list[0];
          run_summary = summary_result_list[1];
          summary_result_list[2].forEach(function (summary) {
            baseline_summary_dict[summary.case_id] = summary;
          });
          baseline_summary = summary_result_list[3];
          replaceChildren(gadget.element.querySelector(".eval-summary"), [
            createElement("p", {}, [
              "Model " + (run_result.model || "?") + ": " + run_summary.pass_count + "/" +
                run_summary.run_count + " passed (" + Math.round(run_summary.pass_rate * 100) + "%)",
              baseline_summary ? formatDelta(run_summary.pass_rate * 100, baseline_summary.pass_rate * 100) ||
                "" : "",
              ", " + run_summary.llm_call_count + " LLM calls, " + run_summary.total_tokens + " tokens",
              baseline_summary ? formatDelta(run_summary.total_tokens, baseline_summary.total_tokens, true) ||
                "" : "",
              ", " + (run_summary.duration_ms / 1000).toFixed(0) + "s."
            ])
          ]);
          return new RSVP.Queue(RSVP.all(summary_list.map(function (summary) {
            return RSVP.all(summary.task_id_list.map(function (task_id) {
              return gadget.getUrlFor({command: "display", options: {jio_key: task_id}});
            }));
          })))
            .push(function (url_list_list) {
              replaceChildren(gadget.element.querySelector(".eval-result-table tbody"),
                summary_list.map(function (summary, index) {
                  var baseline = baseline_summary_dict[summary.case_id];
                  function cell(value, baseline_value, lower_is_better, digit_count) {
                    return createElement("td", {}, [
                      value.toFixed(digit_count || 0),
                      baseline ? formatDelta(value, baseline_value, lower_is_better, digit_count) || "" : ""
                    ]);
                  }
                  return createElement("tr", {}, [
                    createElement("td", {text: summary.case_id}),
                    createElement("td", {}, [
                      createElement("span", {
                        className: summary.pass_count === summary.run_count ? "eval-pass" : "eval-fail",
                        text: summary.pass_count + "/" + summary.run_count
                      }),
                      baseline ? formatDelta(summary.pass_count / summary.run_count,
                        baseline.pass_count / baseline.run_count, false, 2) || "" : ""
                    ]),
                    cell(average(summary.llm_call_count, summary.run_count),
                      baseline && average(baseline.llm_call_count, baseline.run_count), true, 1),
                    cell(average(summary.total_tokens, summary.run_count),
                      baseline && average(baseline.total_tokens, baseline.run_count), true),
                    cell(average(summary.tool_call_count, summary.run_count),
                      baseline && average(baseline.tool_call_count, baseline.run_count), true, 1),
                    cell(summary.tool_error_count, baseline && baseline.tool_error_count, true),
                    cell(summary.repeat_blocked_count, baseline && baseline.repeat_blocked_count, true),
                    cell(summary.retry_count, baseline && baseline.retry_count, true),
                    cell(average(summary.duration_ms, summary.run_count) / 1000,
                      baseline && average(baseline.duration_ms, baseline.run_count) / 1000, true, 1),
                    createElement("td", {text: summary.failed_check_list.join("; ")}),
                    createElement("td", {}, url_list_list[index].map(function (url, i) {
                      return createElement("a", {href: url, text: "#" + (i + 1) + " "});
                    }))
                  ]);
                }));
            });
        });
    })

    .declareMethod("setRunning", function (is_running) {
      this.element.querySelector("button[name='run']").disabled = is_running;
      this.element.querySelector("button[name='stop']").disabled = !is_running;
    })

    .declareJob("runEvaluation", function () {
      var gadget = this,
        case_id_list = Array.prototype.map.call(
          gadget.element.querySelectorAll("input[name='case']:checked"),
          function (input) {
            return input.value;
          }
        ),
        repeat = Math.min(Math.max(parseInt(gadget.element.querySelector("input[name='repeat']").value, 10) || 1,
          1), 10),
        run_id;

      function markNotRun() {
        return RSVP.all(Object.keys(gadget.case_status_dict).filter(function (case_id) {
          return gadget.case_status_dict[case_id].done_count < repeat;
        }).map(function (case_id) {
          var status = gadget.case_status_dict[case_id];
          return gadget.setCaseStatus(case_id, "eval-waiting", status.done_count ?
              "Stopped after " + status.done_count + "/" + repeat + " (" + status.pass_count + " passed)" :
              "Not run");
        }));
      }

      if (!case_id_list.length) {
        return gadget.notifySubmitted({message: "Select at least one case", status: "error"});
      }
      gadget.case_status_dict = {};
      return new RSVP.Queue(RSVP.all(Array.prototype.map.call(
        gadget.element.querySelectorAll(".eval-case-table tr[data-case-id]"),
        function (row) {
          var case_id = row.getAttribute("data-case-id");
          if (case_id_list.indexOf(case_id) === -1) {
            return gadget.setCaseStatus(case_id, null);
          }
          gadget.case_status_dict[case_id] = {done_count: 0, pass_count: 0, end_message_list: []};
          return gadget.setCaseStatus(case_id, "eval-waiting", "Waiting");
        }
      )))
        .push(function () {
          return gadget.setRunning(true);
        })
        .push(function () {
          return gadget.evaluator.runEvaluation(case_id_list, repeat);
        })
        .push(function (result) {
          run_id = result.run_id;
          return markNotRun();
        }, function (error) {
          return markNotRun()
            .push(function () {
              return gadget.notifySubmitted({
                message: "Evaluation failed: " + (error && error.message ? error.message : String(error)),
                status: "error"
              });
            });
        })
        .push(function () {
          return gadget.setRunning(false);
        })
        .push(function () {
          return gadget.refreshRunList(run_id);
        });
    })

    .onEvent("click", function (evt) {
      if (evt.target.name === "run") {
        return this.runEvaluation();
      }
      if (evt.target.name === "stop") {
        return this.evaluator.stop();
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
        return gadget.showRun();
      }
    }, false, false);
}(window, document, rJS, RSVP));
