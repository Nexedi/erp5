/*global window, rJS, RSVP, domsugar */
/*jslint nomen: true, indent: 2, maxerr: 3 */
(function (window, rJS, RSVP, domsugar) {
  "use strict";

  var CASE_TEMPLATE = JSON.stringify({
    id: "my_case",
    title: "What the case checks",
    prompt_list: ["The message of the user."],
    check_list: [
      {type: "answer_contains", value: "expected text"},
      {type: "no_error"}
    ]
  }, null, 2);

  function getCaseEditorCell(text) {
    return domsugar("td", {colspan: 5}, [
      domsugar("textarea", {"class": "eval-case-json", rows: 14, value: text}),
      domsugar("div", [
        domsugar("button", {type: "submit", name: "save_case", text: "Save"}),
        domsugar("button", {type: "submit", name: "cancel_case", text: "Cancel"})
      ])
    ]);
  }

  function formatDelta(value, baseline_value, lower_is_better, digit_count, is_noise) {
    var delta;
    if (baseline_value === undefined || baseline_value === null) {
      return null;
    }
    delta = value - baseline_value;
    if (!delta) {
      return null;
    }
    return domsugar("span", {
      "class": is_noise ? "eval-noise" :
          ((delta < 0) === Boolean(lower_is_better) ? "eval-better" : "eval-worse"),
      text: " (" + (delta > 0 ? "+" : "") + delta.toFixed(digit_count || 0) + (is_noise ? ", within noise" : "") + ")"
    });
  }

  function getVersionLabel(version_id, version_list) {
    var version = version_list.filter(function (version) {
      return version.id === version_id;
    })[0];
    if (!version_id) {
      return "default";
    }
    return version ? String(version.version) : version_id;
  }

  function getRow(case_id, summary, case_comparison, label, url_list) {
    var baseline = (case_comparison && case_comparison.baseline) || {},
      status = case_comparison ? case_comparison.status : "";
    function cell(value, baseline_value, digit_count) {
      if (value === null) {
        return domsugar("td", {text: "n/a"});
      }
      return domsugar("td", [
        value.toFixed(digit_count || 0),
        formatDelta(value, baseline_value, true, digit_count)
      ]);
    }
    return domsugar("tr", [
      domsugar("td", [
        case_id,
        summary.hidden_from_agent ? domsugar("span", {
          "class": "eval-hidden ui-icon ui-icon-eye-slash",
          title: "Hidden from agent"
        }) : null,
        label ? domsugar("div", {"class": "eval-flag", text: label}) : null
      ]),
      domsugar("td", [
        domsugar("span", {
          "class": summary.completed_count && summary.pass_count === summary.completed_count ?
              "eval-pass" : "eval-fail",
          text: summary.pass_count + "/" + summary.completed_count
        }),
        formatDelta(summary.pass_rate, baseline.pass_rate, false, 2, status === "noise"),
        [
          summary.blocked_count ? summary.blocked_count + " not finished" : null,
          status === "changed" ? "definition changed" : null,
          summary.flaky ? "flaky" : null,
          summary.pass_rate === 1 && baseline.pass_rate === 1 ? "saturated" : null
        ].filter(Boolean).map(function (flag) {
          return domsugar("span", {"class": "eval-flag", text: " " + flag});
        })
      ]),
      cell(summary.llm_call_count, baseline.llm_call_count, 1),
      cell(summary.total_tokens, baseline.total_tokens),
      cell(summary.tool_call_count, baseline.tool_call_count, 1),
      cell(summary.tool_error_count, baseline.tool_error_count),
      cell(summary.repeat_blocked_count, baseline.repeat_blocked_count),
      cell(summary.retry_count, baseline.retry_count),
      cell(summary.duration_ms / 1000, baseline.duration_ms && baseline.duration_ms / 1000, 1),
      domsugar("td", summary.failed_check_list.map(function (failed_check) {
        return domsugar("div", {text: failed_check});
      })),
      domsugar("td", url_list.map(function (url, i) {
        return domsugar("a", {href: url, text: "#" + (i + 1) + " "});
      }))
    ]);
  }

  function getRowList(run_report, baseline_report, comparison, url_list_dict, baseline_url_list_dict,
                      run_label, baseline_label) {
    return Object.keys(run_report.case_summary_dict).reduce(function (row_list, case_id) {
      var baseline_summary = baseline_report ? baseline_report.case_summary_dict[case_id] : null;
      if (baseline_summary) {
        row_list.push(getRow(case_id, baseline_summary, null, baseline_label, baseline_url_list_dict[case_id]));
      }
      row_list.push(getRow(case_id, run_report.case_summary_dict[case_id],
        comparison ? comparison.case_dict[case_id] : null, run_label, url_list_dict[case_id]));
      return row_list;
    }, []);
  }

  function getRunParagraph(run_report, title) {
    var run_summary = run_report.run_summary;
    return domsugar("p", [
      title + (run_report.model || "?") + ": " + run_summary.pass_count + "/" +
        run_summary.completed_count + " passed (" + Math.round(run_summary.pass_rate * 100) + "%)",
      run_summary.blocked_count ? domsugar("span", {
        "class": "eval-flag",
        text: ", " + run_summary.blocked_count + " not finished (timeout or LLM server error)"
      }) : null,
      ", " + run_summary.llm_call_count + " LLM calls, " + run_summary.total_tokens + " tokens",
      run_summary.token_unknown_count ? domsugar("span", {
        "class": "eval-flag",
        text: " (" + run_summary.token_unknown_count + " run(s) without token usage)"
      }) : null,
      ", " + (run_summary.duration_ms / 1000).toFixed(0) + "s."
    ]);
  }

  function getComparisonParagraphList(comparison) {
    var paragraph_list = [],
      skipped_text_list = [
        [comparison.skipped_dict.missing, " not in the baseline"],
        [comparison.skipped_dict.blocked, " not finished"],
        [comparison.skipped_dict.changed, " with a changed definition"]
      ].filter(function (skipped) {
        return skipped[0];
      }).map(function (skipped) {
        return skipped[0] + skipped[1];
      });
    ["visible", "hidden"].forEach(function (group_key) {
      var group = comparison.group_dict[group_key];
      if (!group) {
        return;
      }
      paragraph_list.push(domsugar("p", [
        (group_key === "visible" ? "Visible" : "Hidden") + " cases compared with the baseline: " + group.case_count +
          ", pass rate " + Math.round(group.pass_rate * 100) + "%",
        formatDelta(Math.round(group.pass_rate * 100), Math.round(group.baseline_pass_rate * 100), false, 0,
          group.noise),
        group.improved_count ? domsugar("span", {"class": "eval-better", text: ", " + group.improved_count +
          " improved"}) : null,
        group.regressed_count ? domsugar("span", {"class": "eval-worse", text: ", " + group.regressed_count +
          " regressed"}) : null,
        group.total_tokens === null ? ", tokens n/a" : ", " + Math.round(group.total_tokens) + " tokens per run",
        group.total_tokens === null ? null :
            formatDelta(Math.round(group.total_tokens), Math.round(group.baseline_total_tokens), true)
      ]));
    });
    if (!paragraph_list.length) {
      paragraph_list.push(domsugar("p", {"class": "eval-flag", text: "No case to compare with the baseline."}));
    }
    if (skipped_text_list.length) {
      paragraph_list.push(domsugar("p", {"class": "eval-flag",
        text: "Not compared: " + skipped_text_list.join(", ") + "."}));
    }
    return paragraph_list;
  }

  rJS(window)
    .setState({
      run_id: "",
      baseline_id: ""
    })
    .declareAcquiredMethod("updateHeader", "updateHeader")
    .declareAcquiredMethod("getUrlFor", "getUrlFor")
    .declareAcquiredMethod("notifySubmitted", "notifySubmitted")
    .declareAcquiredMethod("getSettingList", "getSettingList")
    .declareAcquiredMethod("jio_post", "jio_post")
    .declareAcquiredMethod("jio_get", "jio_get")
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
    .allowPublicAcquisition("updateHeader", function () {
      return;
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
              return gadget.loadCaseList();
            })
            .push(function () {
              return gadget.loadVersionList();
            })
            .push(function () {
              return gadget.loadRunList("");
            });
        });
    })

    .declareMethod("loadCaseList", function () {
      var gadget = this,
        case_list;
      return gadget.evaluator.getCaseList()
        .push(function (result) {
          case_list = result;
          return RSVP.all(case_list.map(function (case_item) {
            return gadget.evaluator.describeCheckList(case_item.eval_case.check_list);
          }));
        })
        .push(function (check_description_list_list) {
          gadget.case_dict = {};
          domsugar(gadget.element.querySelector(".eval-case-table tbody"), case_list.length ?
            case_list.map(function (case_item, index) {
              var eval_case = case_item.eval_case;
              gadget.case_dict[case_item.jio_key] = eval_case;
              return domsugar("tr", {"data-case-id": eval_case.id}, [
                domsugar("td", [
                  domsugar("input", {type: "checkbox", name: "case", value: eval_case.id, checked: true})
                ]),
                domsugar("td", [
                  eval_case.id,
                  eval_case.hidden_from_agent ? domsugar("span", {
                    "class": "eval-hidden ui-icon ui-icon-eye-slash",
                    title: "Hidden from agent"
                  }) : null,
                  domsugar("div", [
                    domsugar("button", {type: "submit", name: "edit_case", value: case_item.jio_key, title: "Edit",
                      "class": "eval-icon-button ui-btn-icon-notext ui-icon-pencil"}),
                    domsugar("button", {type: "submit", name: "remove_case", value: case_item.jio_key, title: "Remove",
                      "class": "eval-icon-button ui-btn-icon-notext ui-icon-trash-o"})
                  ])
                ]),
                domsugar("td", {text: eval_case.title || ""}),
                domsugar("td", {text: check_description_list_list[index].join("; ")}),
                domsugar("td", {"class": "eval-case-status"})
              ]);
            }) : [
              domsugar("tr", {"class": "eval-case-empty"}, [
                domsugar("td", {colspan: 5, text: "No case: load the default cases or add a new case."})
              ])
            ]);
        });
    })

    .declareJob("loadDefaultCaseList", function () {
      var gadget = this;
      return gadget.evaluator.loadDefaultCaseList()
        .push(function (count) {
          return gadget.loadCaseList()
            .push(function () {
              return gadget.notifySubmitted({
                message: count ? count + " default case(s) loaded" : "The default cases are already loaded",
                status: "success"
              });
            });
        });
    })

    .declareJob("startSelfImprovement", function () {
      var gadget = this,
        case_id_list = Array.prototype.map.call(
          gadget.element.querySelectorAll("input[name='case']:checked"),
          function (input) {
            return input.value;
          }
        ),
        hidden_case_id_list = Object.keys(gadget.case_dict).map(function (jio_key) {
          return gadget.case_dict[jio_key];
        }).filter(function (eval_case) {
          return eval_case.hidden_from_agent;
        }).map(function (eval_case) {
          return eval_case.id;
        }),
        visible_case_id_list = case_id_list.filter(function (case_id) {
          return hidden_case_id_list.indexOf(case_id) === -1;
        }),
        hidden_case_count = case_id_list.length - visible_case_id_list.length,
        date = new Date().toISOString(),
        prompt = "Improve your harness on these evaluation cases: " + visible_case_id_list.join(", ") +
          (hidden_case_count ? ", and " + hidden_case_count + " hidden case(s): you can not see them, " +
            "run_evaluation runs them with the others and gives only their totals" : "") + ".\n" +
          "1. Read the code first: list the files with harness_version, then read the ones these cases " +
          "depend on (the system prompt of the agent, the tools the cases use); use the pattern of " +
          "read_file to find the parts you need.\n" +
          "2. Run the cases once with run_evaluation (repeat 3) to see which checks fail and why. If every " +
          "run passes, stop there: do not create a version, tell me that there is nothing to fix.\n" +
          "3. From the code and the failed checks, propose a better version: create it with harness_version " +
          "and change it (system prompt, tool descriptions, code) to fix the failed checks only: each " +
          "change must answer a failed check.\n" +
          "4. Compare the version with the version in use (the default if none is chosen) with " +
          "run_evaluation (version_id, repeat 3).\n" +
          "5. If the verdict is not \"better\", you can change the version and compare again: at most 3 " +
          "comparisons and 2 versions in all. Do not run anything else.\n" +
          "At the end, tell me what you changed and the failed check each change fixes, the version and " +
          "the result of the last comparison. You can not activate the version: I will review it.",
        task_id;
      if (!case_id_list.length) {
        return gadget.notifySubmitted({message: "Select at least one case", status: "error"});
      }
      return gadget.jio_post({
        portal_type: "Artificial Task",
        parent_relative_url: "artificial_task_module",
        state: "started",
        modification_date: date,
        creation_date: date,
        title: "[self-improvement] " + case_id_list.join(", "),
        self_improvement_case_id_list: JSON.stringify(case_id_list)
      })
        .push(function (id) {
          task_id = id;
          return gadget.jio_post({
            portal_type: "Artificial Task Line",
            parent_relative_url: task_id,
            text_content: prompt,
            int_index: 0,
            response: false,
            author_title: "",
            attachment_name: "",
            date: date
          });
        })
        .push(function () {
          return gadget.jio_get(task_id);
        })
        .push(function (doc) {
          gadget.case_summary_dict = {};
          gadget.case_id_list = case_id_list;
          return new RSVP.Queue()
            .push(function () {
              return gadget.dropGadget("self_improvement");
            })
            .push(undefined, function () {
              return;
            })
            .push(function () {
              var task_element = window.document.createElement("div");
              gadget.element.querySelector(".eval-self-improvement").replaceChildren(task_element);
              return gadget.declareGadget("gadget_officejs_harness_ai_artificial_task_view.html",
                {scope: "self_improvement", element: task_element});
            })
            .push(function (task_view) {
              return task_view.render({jio_key: task_id, doc: doc});
            });
        });
    })

    .declareJob("saveCase", function (text) {
      var gadget = this;
      return gadget.evaluator.saveCase(text)
        .push(function () {
          return gadget.loadCaseList();
        })
        .push(function () {
          return gadget.notifySubmitted({message: "Case saved", status: "success"});
        }, function (error) {
          return gadget.notifySubmitted({
            message: "Case not saved: " + (error && error.message ? error.message : String(error)),
            status: "error"
          });
        });
    })

    .declareJob("removeCase", function (jio_key) {
      var gadget = this;
      return gadget.evaluator.removeCase(jio_key)
        .push(function () {
          return gadget.loadCaseList();
        })
        .push(function () {
          return gadget.notifySubmitted({message: "Case removed", status: "success"});
        });
    })

    .declareMethod("loadVersionList", function () {
      var gadget = this;
      return gadget.evaluator.getVersionList()
        .push(function (result) {
          var option_list = [{id: "", label: "default"}].concat(result.version_list.map(function (version) {
              return {
                id: version.id,
                label: version.version + (version.id === result.active_id ? " (in use)" : "") +
                  " - " + (version.description || "")
              };
            }));
          gadget.version_list = result.version_list;
          domsugar(gadget.element.querySelector("select[name='version_id']"), option_list.map(function (option) {
            return domsugar("option", {value: option.id, text: option.label});
          }));
          domsugar(gadget.element.querySelector("select[name='compare_version_id']"), [
            domsugar("option", {value: "-", text: ""})
          ].concat(option_list.map(function (option) {
            return domsugar("option", {value: option.id, text: option.label});
          })));
          gadget.element.querySelector("select[name='version_id']").value = result.active_id;
        });
    })

    .declareMethod("loadRunList", function (run_id) {
      var gadget = this;
      return gadget.evaluator.getRunList()
        .push(function (run_list) {
          return gadget.changeState({
            run_list: JSON.stringify(run_list),
            run_id: run_id
          });
        });
    })

    .declareMethod("getUrlListDict", function (report) {
      var gadget = this,
        case_id_list = Object.keys(report.case_summary_dict);
      return new RSVP.Queue(RSVP.all(case_id_list.map(function (case_id) {
        return RSVP.all(report.case_summary_dict[case_id].task_id_list.map(function (task_id) {
          return gadget.getUrlFor({command: "push_history", options: {jio_key: task_id}});
        }));
      })))
        .push(function (url_list_list) {
          var url_list_dict = {};
          case_id_list.forEach(function (case_id, index) {
            url_list_dict[case_id] = url_list_list[index];
          });
          return url_list_dict;
        });
    })

    .declareMethod("showRun", function (run, baseline_run) {
      var gadget = this,
        run_report,
        baseline_report;
      if (!run) {
        domsugar(gadget.element.querySelector(".eval-summary"), []);
        domsugar(gadget.element.querySelector(".eval-result-table tbody"), []);
        return;
      }
      return new RSVP.Queue(RSVP.all([
        gadget.evaluator.getRunReport(run.id),
        baseline_run ? gadget.evaluator.getRunReport(baseline_run.id) : null
      ]))
        .push(function (report_list) {
          run_report = report_list[0];
          baseline_report = report_list[1];
          return RSVP.all([
            gadget.getUrlListDict(run_report),
            baseline_report ? gadget.evaluator.compareRunReport(run_report, baseline_report) : null,
            baseline_report ? gadget.getUrlListDict(baseline_report) : {}
          ]);
        })
        .push(function (result_list) {
          var comparison = result_list[1],
            paragraph_list = [getRunParagraph(run_report, "Model ")];
          if (comparison) {
            if (run_report.model !== baseline_report.model) {
              paragraph_list.push(domsugar("p", {"class": "eval-flag", text: "The baseline used another model: " +
                (baseline_report.model || "?") + "."}));
            }
            if (run_report.harness_version_id !== undefined &&
                baseline_report.harness_version_id !== undefined &&
                run_report.harness_version_id !== baseline_report.harness_version_id) {
              paragraph_list.push(domsugar("p", {"class": "eval-flag",
                text: "The baseline used another harness version."}));
            }
            paragraph_list = paragraph_list.concat(getComparisonParagraphList(comparison));
          }
          domsugar(gadget.element.querySelector(".eval-summary"), paragraph_list);
          domsugar(gadget.element.querySelector(".eval-result-table tbody"),
            getRowList(run_report, baseline_report, comparison, result_list[0], result_list[2],
              baseline_report ? "run: " + run.title : null,
              baseline_report ? "baseline: " + baseline_run.title : null));
        });
    })

    .declareMethod("showComparisonRun", function (run) {
      var gadget = this,
        version_list = gadget.version_list || [],
        candidate_label = getVersionLabel(run.candidate_version_id, version_list),
        baseline_label = getVersionLabel(run.baseline_version_id, version_list),
        run_report,
        baseline_report;
      return new RSVP.Queue(RSVP.all([
        gadget.evaluator.getRunReport(run.id, run.candidate_version_id),
        gadget.evaluator.getRunReport(run.id, run.baseline_version_id)
      ]))
        .push(function (report_list) {
          run_report = report_list[0];
          baseline_report = report_list[1];
          return RSVP.all([
            gadget.getUrlListDict(run_report),
            gadget.evaluator.compareRunReport(run_report, baseline_report),
            gadget.getUrlListDict(baseline_report)
          ]);
        })
        .push(function (result_list) {
          var comparison = result_list[1];
          domsugar(gadget.element.querySelector(".eval-summary"), [
            domsugar("p", [
              "Version " + candidate_label + " compared with " + baseline_label + ": ",
              domsugar("strong", {
                "class": comparison.verdict === "better" ? "eval-better" :
                    (comparison.verdict === "worse" ? "eval-worse" : ""),
                text: run.status === "done" ? comparison.verdict : "not finished (" + run.status + ")"
              }),
              "."
            ]),
            getRunParagraph(run_report, "Candidate, model ")
          ].concat(getComparisonParagraphList(comparison)));
          domsugar(gadget.element.querySelector(".eval-result-table tbody"),
            getRowList(run_report, baseline_report, comparison, result_list[0], result_list[2],
              "candidate: " + candidate_label, "baseline: " + baseline_label));
        });
    })

    .onStateChange(function (modification_dict) {
      var gadget = this,
        run_select = gadget.element.querySelector("select[name='run_id']"),
        baseline_select = gadget.element.querySelector("select[name='baseline_id']"),
        run_list = JSON.parse(gadget.state.run_list),
        version_list = gadget.version_list || [],
        selected_run = run_list.filter(function (run) {
          return run.id === gadget.state.run_id;
        })[0],
        baseline_run = run_list.filter(function (run) {
          return run.id === gadget.state.baseline_id;
        })[0],
        is_comparison = Boolean(selected_run && selected_run.kind === "comparison");

      function getOptionList() {
        return [domsugar("option", {value: "", text: ""})].concat(run_list.map(function (run) {
          return domsugar("option", {
            value: run.id,
            text: run.title + " - " + (run.model || "") + " - " +
              (run.kind === "comparison" ? getVersionLabel(run.candidate_version_id, version_list) +
                " compared with " + getVersionLabel(run.baseline_version_id, version_list) + " - " +
                (run.verdict || run.status) :
                  (run.pass_count || 0) + "/" + (run.run_count || 0) +
                  (run.status === "done" ? "" : " (" + run.status + ")"))
          });
        }));
      }

      if (modification_dict.hasOwnProperty("run_list")) {
        domsugar(run_select, getOptionList());
        domsugar(baseline_select, getOptionList());
      }
      if (modification_dict.hasOwnProperty("run_list") || modification_dict.hasOwnProperty("run_id")) {
        run_select.value = gadget.state.run_id;
        baseline_select.value = is_comparison ? "" : gadget.state.baseline_id;
        baseline_select.disabled = is_comparison;
      }
      if (is_comparison) {
        return gadget.showComparisonRun(selected_run);
      }
      return gadget.showRun(selected_run, baseline_run);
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

    .declareJob("runEvaluation", function (version_id_list) {
      var gadget = this,
        case_id_list = Array.prototype.map.call(
          gadget.element.querySelectorAll("input[name='case']:checked"),
          function (input) {
            return input.value;
          }
        ),
        run_id = "";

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
          gadget.element.querySelector("button[name='run']").hidden = true;
          gadget.element.querySelector("button[name='stop']").hidden = false;
          gadget.element.querySelector("button[name='stop']").disabled = false;
          return gadget.notifySubmitted({
            message: (version_id_list.length === 2 ? "Comparison" : "Evaluation") + " started: " + case_id_list.length + " case(s)",
            status: "success"
          });
        })
        .push(function () {
          return gadget.evaluator.runEvaluation(case_id_list,
            gadget.element.querySelector("input[name='repeat']").value, version_id_list);
        })
        .push(function (result) {
          run_id = result.run_id;
          return gadget.notifySubmitted({
            message: "Evaluation " + result.status + ": " + result.case_result_list.filter(function (case_result) {
              return case_result.pass;
            }).length + "/" + result.case_result_list.length + " run(s) passed",
            status: "success"
          });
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
          gadget.element.querySelector("button[name='run']").hidden = false;
          gadget.element.querySelector("button[name='stop']").hidden = true;
          return gadget.loadRunList(run_id);
        });
    })

    .onEvent("submit", function (evt) {
      var button = evt.submitter,
        button_name = button.name,
        tbody,
        version_id,
        compare_version_id;
      if (button_name === "run") {
        version_id = this.element.querySelector("select[name='version_id']").value;
        compare_version_id = this.element.querySelector("select[name='compare_version_id']").value;
        if (compare_version_id === "-") {
          return this.runEvaluation([version_id]);
        }
        if (compare_version_id === version_id) {
          return this.notifySubmitted({message: "Choose two different versions", status: "error"});
        }
        return this.runEvaluation([compare_version_id, version_id]);
      }
      if (button_name === "stop") {
        return this.stopEvaluation();
      }
      if (button_name === "load_default_case") {
        return this.loadDefaultCaseList();
      }
      if (button_name === "start_self_improvement") {
        return this.startSelfImprovement();
      }
      if (button_name === "save_case") {
        return this.saveCase(button.closest("td").querySelector("textarea").value);
      }
      if (button_name === "cancel_case") {
        return this.loadCaseList();
      }
      if (button_name === "new_case") {
        tbody = this.element.querySelector(".eval-case-table tbody");
        if (tbody.querySelector(".eval-case-empty")) {
          tbody.removeChild(tbody.querySelector(".eval-case-empty"));
        }
        tbody.appendChild(domsugar("tr", [getCaseEditorCell(CASE_TEMPLATE)]));
        return;
      }
      if (button_name === "edit_case") {
        domsugar(button.closest("tr"), [getCaseEditorCell(JSON.stringify(this.case_dict[button.value], null, 2))]);
        return;
      }
      if (button_name === "remove_case") {
        return this.removeCase(button.value);
      }
    }, false, true)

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
