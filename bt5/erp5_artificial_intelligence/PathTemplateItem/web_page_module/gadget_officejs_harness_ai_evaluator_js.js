/*global window, document, rJS, RSVP, Blob, atob, fetch, setTimeout, clearTimeout, Uint8Array */
/*jslint nomen: true, indent: 2, maxerr: 3 */
// Evaluation of the agent: runs each case of the case list as a real
// Artificial Task, in a task view declared here, with the LLM of the
// settings, then scores its answer and its trace with the checks of the case.
// The runs are stored as "Artificial Evaluation Run" documents, with the
// result of each case in their "result" attachment.
(function (window, document, rJS, RSVP) {
  "use strict";

  var CASE_LIST_URL = "gadget_officejs_harness_ai_eval_case_list.json",
    TASK_VIEW_URL = "gadget_officejs_harness_ai_artificial_task_view.html",
    RUN_PORTAL_TYPE = "Artificial Evaluation Run",
    DEFAULT_TIMEOUT_MS = 600000,
    // After a cancel, how long to wait for the agent to say it stopped.
    CANCEL_GRACE_MS = 15000,
    END_MESSAGE_LIST = ["Completed", "Error", "Cancelled"],
    REPEAT_BLOCKED_PATTERN = /^Not run: (you already made this exact call|the same call was repeated)/,
    TOOL_ERROR_PATTERN = /^(Error|ERROR)\b/;

  // "/body/flags" is a regular expression (case insensitive by default),
  // anything else a plain text searched case insensitively.
  function toRegExp(value) {
    var match = /^\/(.*)\/([a-z]*)$/.exec(value);
    if (match) {
      return new RegExp(match[1], match[2] || "i");
    }
    return new RegExp(value.replace(/[.*+?\^${}()|\[\]\\]/g, "\\$&"), "i");
  }

  function dataUrlToBlob(data_url) {
    var match = /^data:([^;,]*)(;base64)?,([\s\S]*)$/.exec(data_url),
      binary,
      byte_list,
      i;
    if (!match[2]) {
      return new Blob([decodeURIComponent(match[3])], {type: match[1]});
    }
    binary = atob(match[3]);
    byte_list = new Uint8Array(binary.length);
    for (i = 0; i < binary.length; i += 1) {
      byte_list[i] = binary.charCodeAt(i);
    }
    return new Blob([byte_list], {type: match[1]});
  }

  // attachment: {file_name, data_url}, {file_name, mime, text}, or a long
  // text of filler_count filler_line, with needle_line at needle_index.
  function getAttachmentBlob(attachment) {
    var line_list = [],
      i;
    if (attachment.data_url) {
      return dataUrlToBlob(attachment.data_url);
    }
    if (attachment.filler_line) {
      for (i = 0; i < attachment.filler_count; i += 1) {
        line_list.push(attachment.filler_line);
      }
      line_list.splice(attachment.needle_index || 0, 0, attachment.needle_line);
      return new Blob([line_list.join("\n") + "\n"], {type: attachment.mime || "text/plain"});
    }
    return new Blob([attachment.text || ""], {type: attachment.mime || "text/plain"});
  }

  function getAppUrl() {
    return window.location.href.replace(window.location.hash, "").replace(/[^\/]*$/, "");
  }

  function createUsage() {
    return {call_count: 0, prompt_tokens: 0, completion_tokens: 0, total_tokens: 0, cached_tokens: 0};
  }

  function addUsage(usage, added) {
    Object.keys(usage).forEach(function (key) {
      usage[key] += (added && added[key]) || 0;
    });
  }

  // The metrics of a processing, from its trace (see the agent).
  function analyzeTrace(trace) {
    var metrics = {
        usage: createUsage(),
        tool_call_count: 0,
        tool_count_dict: {},
        tool_error_count: 0,
        repeat_blocked_count: 0,
        retry_count: 0,
        compaction_count: 0,
        turn_limit: false,
        error: null
      },
      assistant_usage = createUsage(),
      usage_totals = null;
    trace.forEach(function (entry) {
      var content = typeof entry.content === "string" ? entry.content : "";
      if (entry.role === "assistant") {
        if (entry.usage) {
          addUsage(assistant_usage, entry.usage);
        }
        (entry.tool_calls || []).forEach(function (tool_call) {
          var name = tool_call["function"].name;
          metrics.tool_call_count += 1;
          metrics.tool_count_dict[name] = (metrics.tool_count_dict[name] || 0) + 1;
        });
      } else if (entry.role === "tool") {
        if (REPEAT_BLOCKED_PATTERN.test(content)) {
          metrics.repeat_blocked_count += 1;
        } else if (TOOL_ERROR_PATTERN.test(content)) {
          metrics.tool_error_count += 1;
        }
      } else if (entry.role === "note") {
        if (/_retry$/.test(entry.name)) {
          metrics.retry_count += 1;
        } else if (entry.name === "compact_history" && content.indexOf("Conversation getting long") === 0) {
          metrics.compaction_count += 1;
        } else if (entry.name === "turn_limit") {
          metrics.turn_limit = true;
        } else if (entry.name === "error") {
          metrics.error = content.split("\n")[0];
        } else if (entry.name === "usage_totals" && entry.usage_totals) {
          usage_totals = entry.usage_totals;
        }
      }
    });
    // The usage totals of the task count the compactions and the
    // sub-agents too, but the agent writes them only when it completes.
    addUsage(metrics.usage, usage_totals || assistant_usage);
    return metrics;
  }

  function runCheck(check, answer, metrics, end_message) {
    var count;
    switch (check.type) {
    case "answer_contains":
      return toRegExp(check.value).test(answer);
    case "answer_not_contains":
      return !toRegExp(check.value).test(answer);
    case "tool_called":
      count = metrics.tool_count_dict[check.name] || 0;
      return count >= (check.min || 1) && (check.max === undefined || count <= check.max);
    case "tool_not_called":
      return check.name ? !metrics.tool_count_dict[check.name] : metrics.tool_call_count === 0;
    case "max_llm_calls":
      return metrics.usage.call_count <= check.value;
    case "no_error":
      return end_message === "Completed" && !metrics.error;
    case "no_turn_limit":
      return !metrics.turn_limit;
    default:
      throw new Error("Unknown check type: " + check.type);
    }
  }

  function describeCheck(check) {
    return check.type + (check.name ? " " + check.name : "") +
      (check.value !== undefined ? " " + check.value : "") +
      (check.min !== undefined ? " min " + check.min : "") +
      (check.max !== undefined ? " max " + check.max : "");
  }

  // The results of the runs of each case, in the order of the case list.
  function summarizeByCase(case_result_list) {
    var summary_dict = {},
      case_id_list = [];
    case_result_list.forEach(function (case_result) {
      var summary = summary_dict[case_result.case_id];
      if (!summary) {
        summary = summary_dict[case_result.case_id] = {
          case_id: case_result.case_id,
          run_count: 0,
          pass_count: 0,
          llm_call_count: 0,
          total_tokens: 0,
          tool_call_count: 0,
          tool_error_count: 0,
          repeat_blocked_count: 0,
          retry_count: 0,
          duration_ms: 0,
          failed_check_list: [],
          task_id_list: []
        };
        case_id_list.push(case_result.case_id);
      }
      summary.run_count += 1;
      summary.pass_count += case_result.pass ? 1 : 0;
      summary.llm_call_count += case_result.metrics.usage.call_count;
      summary.total_tokens += case_result.metrics.usage.total_tokens;
      summary.tool_call_count += case_result.metrics.tool_call_count;
      summary.tool_error_count += case_result.metrics.tool_error_count;
      summary.repeat_blocked_count += case_result.metrics.repeat_blocked_count;
      summary.retry_count += case_result.metrics.retry_count;
      summary.duration_ms += case_result.duration_ms;
      summary.task_id_list.push(case_result.task_id);
      case_result.check_result_list.forEach(function (check_result) {
        if (!check_result.ok && summary.failed_check_list.indexOf(check_result.description) === -1) {
          summary.failed_check_list.push(check_result.description);
        }
      });
      if (case_result.end_message !== "Completed" &&
          summary.failed_check_list.indexOf(case_result.end_message) === -1) {
        summary.failed_check_list.push(case_result.end_message);
      }
    });
    return case_id_list.map(function (case_id) {
      return summary_dict[case_id];
    });
  }

  function summarizeRun(case_result_list) {
    var run_summary = {run_count: 0, pass_count: 0, total_tokens: 0, llm_call_count: 0, duration_ms: 0};
    case_result_list.forEach(function (case_result) {
      run_summary.run_count += 1;
      run_summary.pass_count += case_result.pass ? 1 : 0;
      run_summary.total_tokens += case_result.metrics.usage.total_tokens;
      run_summary.llm_call_count += case_result.metrics.usage.call_count;
      run_summary.duration_ms += case_result.duration_ms;
    });
    run_summary.pass_rate = run_summary.run_count ? run_summary.pass_count / run_summary.run_count : 0;
    return run_summary;
  }

  rJS(window)
    .declareAcquiredMethod("getSettingList", "getSettingList")
    .declareAcquiredMethod("notifyEvaluationProgress", "notifyEvaluationProgress")
    .declareAcquiredMethod("jio_post", "jio_post")
    .declareAcquiredMethod("jio_put", "jio_put")
    .declareAcquiredMethod("jio_get", "jio_get")
    .declareAcquiredMethod("jio_remove", "jio_remove")
    .declareAcquiredMethod("jio_allDocs", "jio_allDocs")
    .declareAcquiredMethod("jio_getAttachment", "jio_getAttachment")
    .declareAcquiredMethod("jio_putAttachment", "jio_putAttachment")

    // For the task view of the case being run.
    .allowPublicAcquisition("updateHeader", function () {
      return;
    })
    .allowPublicAcquisition("notifySubmitted", function (argument_list) {
      var message = (argument_list[0] || {}).message;
      if (this.task_end && END_MESSAGE_LIST.indexOf(message) !== -1) {
        this.task_end(message);
      }
    })
    // A batch run can not wait for the confirmation of the user.
    .allowPublicAcquisition("getSettingList", function (argument_list) {
      var gadget = this,
        key_list = argument_list[0];
      return gadget.getSettingList(key_list)
        .push(function (value_list) {
          return key_list.map(function (key, i) {
            if (key === "ask_tool_confirmation") {
              return false;
            }
            if (key === "max_loop_count" && gadget.current_case && gadget.current_case.max_loop_count) {
              return gadget.current_case.max_loop_count;
            }
            return value_list[i];
          });
        });
    })

    .declareMethod("render", function () {
      return;
    })

    // The cases of the case list, each with check_description_list.
    .declareMethod("getCaseList", function () {
      var gadget = this;
      if (gadget.case_list) {
        return gadget.case_list;
      }
      return new RSVP.Queue()
        .push(function () {
          return fetch(CASE_LIST_URL, {credentials: "same-origin"});
        })
        .push(function (response) {
          if (!response.ok) {
            throw new Error("Can not load the case list: " + response.status);
          }
          return response.json();
        })
        .push(function (json) {
          gadget.case_list = json.case_list.map(function (eval_case) {
            return Object.assign({}, eval_case, {
              check_description_list: eval_case.check_list.map(describeCheck)
            });
          });
          return gadget.case_list;
        });
    })

    // The stored runs, the latest first.
    .declareMethod("getRunList", function () {
      return this.jio_allDocs({
        query: 'portal_type:"' + RUN_PORTAL_TYPE + '"',
        select_list: ["title", "date", "model", "status", "pass_count", "run_count"],
        sort_on: [["date", "descending"]]
      })
        .push(function (result) {
          return (result.data.rows || []).map(function (row) {
            return Object.assign({id: row.id}, row.value);
          });
        });
    })

    .declareMethod("getRunResult", function (run_id) {
      if (!run_id) {
        return null;
      }
      return this.jio_getAttachment(run_id, "result", {format: "json"})
        .push(undefined, function (error) {
          if (error && error.status_code === 404) {
            return null;
          }
          throw error;
        });
    })

    .declareMethod("summarizeByCase", function (case_result_list) {
      return summarizeByCase(case_result_list);
    })

    .declareMethod("summarizeRun", function (case_result_list) {
      return summarizeRun(case_result_list);
    })

    .declareMethod("removeDefinedToolList", function (name_list) {
      var gadget = this;
      return RSVP.all((name_list || []).map(function (name) {
        return gadget.jio_allDocs({
          query: 'portal_type:"Web Script" AND reference:"' + name + '"',
          select_list: []
        })
          .push(function (result) {
            return RSVP.all((result.data.rows || []).map(function (row) {
              return gadget.jio_remove(row.id);
            }));
          });
      }));
    })

    // The final answer and the trace of the task.
    .declareMethod("readTaskResult", function (task_id) {
      var gadget = this;
      return gadget.jio_allDocs({
        query: 'portal_type:"Artificial Task Line" AND parent_relative_url:"' + task_id + '"',
        select_list: ["text_content", "response", "int_index"]
      })
        .push(function (result) {
          var row_list = (result.data.rows || []).filter(function (row) {
            return row.value.response;
          }).sort(function (a, b) {
            return (a.value.int_index || 0) - (b.value.int_index || 0);
          }),
            row = row_list[row_list.length - 1];
          if (!row) {
            return {answer: "", trace: []};
          }
          return gadget.jio_getAttachment(row.id, "trace", {format: "text"})
            .push(function (text) {
              return {answer: row.value.text_content || "", trace: JSON.parse(text || "[]")};
            }, function () {
              return {answer: row.value.text_content || "", trace: []};
            });
        });
    })

    // Cancels the processing of the current case: the agent then says it
    // was cancelled, or after CANCEL_GRACE_MS the case ends anyway.
    .declareMethod("cancelCurrentTask", function (end_message) {
      var gadget = this,
        task_view = gadget.current_task_view,
        task_end = gadget.task_end;
      if (!task_view || !task_end) {
        return;
      }
      gadget.cancel_end_message = end_message || "Cancelled";
      setTimeout(function () {
        if (gadget.task_end === task_end) {
          task_end(gadget.cancel_end_message);
        }
      }, CANCEL_GRACE_MS);
      return task_view.getDeclaredGadget("gadget_agent")
        .push(function (agent) {
          return agent.cancelProcessing();
        })
        .push(undefined, function () {
          return;
        });
    })

    // Stops the evaluation being run: the current case is cancelled, and
    // the next ones are not run.
    .declareMethod("stop", function () {
      this.stop_requested = true;
      return this.cancelCurrentTask("Cancelled");
    })

    .declareMethod("runCase", function (eval_case, repeat_index) {
      var gadget = this,
        date = new Date().toISOString(),
        scope = "eval_task_" + (gadget.task_counter = (gadget.task_counter || 0) + 1),
        attachment = eval_case.attachment,
        task_element,
        task_id,
        start_time,
        timer;

      function clean() {
        clearTimeout(timer);
        gadget.task_end = null;
        gadget.current_task_view = null;
        gadget.current_case = null;
        if (task_element && task_element.parentNode) {
          task_element.parentNode.removeChild(task_element);
        }
        return new RSVP.Queue()
          .push(function () {
            return gadget.dropGadget(scope);
          })
          .push(undefined, function () {
            return;
          });
      }

      gadget.current_case = eval_case;
      gadget.cancel_end_message = null;
      return gadget.removeDefinedToolList(eval_case.cleanup_defined_tool_list)
        .push(function () {
          return gadget.jio_post({
            portal_type: "Artificial Task",
            parent_relative_url: "artificial_task_module",
            state: "started",
            modification_date: date,
            creation_date: date,
            title: "[eval] " + eval_case.id + " #" + (repeat_index + 1)
          });
        })
        .push(function (id) {
          task_id = id;
          return gadget.jio_post({
            portal_type: "Artificial Task Line",
            parent_relative_url: task_id,
            text_content: eval_case.prompt.replace(/\{\{app_url\}\}/g, getAppUrl()),
            int_index: 0,
            response: false,
            author_title: "",
            attachment_name: attachment ? attachment.file_name : "",
            date: date
          });
        })
        .push(function (task_line_id) {
          if (attachment) {
            return gadget.jio_putAttachment(task_line_id, "file", getAttachmentBlob(attachment));
          }
        })
        .push(function () {
          return gadget.jio_get(task_id);
        })
        .push(function (doc) {
          task_element = document.createElement("div");
          gadget.element.appendChild(task_element);
          return gadget.declareGadget(TASK_VIEW_URL, {
            scope: scope,
            element: task_element.appendChild(document.createElement("div"))
          })
            .push(function (task_view) {
              var end_promise = new RSVP.Promise(function (resolve) {
                gadget.task_end = resolve;
              });
              gadget.current_task_view = task_view;
              start_time = Date.now();
              timer = setTimeout(function () {
                gadget.cancelCurrentTask("Timeout");
              }, eval_case.timeout_ms || DEFAULT_TIMEOUT_MS);
              return task_view.render({jio_key: task_id, doc: doc})
                .push(function () {
                  return end_promise;
                });
            });
        })
        .push(function (end_message) {
          var duration_ms = Date.now() - start_time;
          if (end_message === "Cancelled" && gadget.cancel_end_message) {
            end_message = gadget.cancel_end_message;
          }
          return gadget.readTaskResult(task_id)
            .push(function (task_result) {
              var metrics = analyzeTrace(task_result.trace),
                check_result_list = eval_case.check_list.map(function (check) {
                  return {
                    description: describeCheck(check),
                    ok: runCheck(check, task_result.answer, metrics, end_message)
                  };
                }),
                ok_count = check_result_list.filter(function (check_result) {
                  return check_result.ok;
                }).length;
              return {
                case_id: eval_case.id,
                repeat_index: repeat_index,
                task_id: task_id,
                end_message: end_message,
                answer: task_result.answer,
                metrics: metrics,
                check_result_list: check_result_list,
                pass: end_message === "Completed" && ok_count === check_result_list.length,
                score: check_result_list.length ? ok_count / check_result_list.length : 0,
                duration_ms: duration_ms
              };
            });
        })
        .push(function (case_result) {
          return new RSVP.Queue(RSVP.all([
            clean(),
            gadget.removeDefinedToolList(eval_case.cleanup_defined_tool_list)
          ]))
            .push(function () {
              return case_result;
            });
        }, function (error) {
          return clean()
            .push(function () {
              throw error;
            });
        });
    })

    .declareMethod("storeRun", function (run_id, run_doc, case_result_list, status) {
      var gadget = this,
        run_summary = summarizeRun(case_result_list);
      return gadget.jio_put(run_id, Object.assign({}, run_doc, {
        status: status,
        run_count: run_summary.run_count,
        pass_count: run_summary.pass_count,
        pass_rate: run_summary.pass_rate,
        total_tokens: run_summary.total_tokens,
        llm_call_count: run_summary.llm_call_count,
        duration_ms: run_summary.duration_ms
      }))
        .push(function () {
          return gadget.jio_putAttachment(run_id, "result", new Blob([JSON.stringify({
            model: run_doc.model,
            setting_dict: run_doc.setting_dict,
            case_result_list: case_result_list
          })], {type: "application/json"}));
        });
    })

    // Runs the cases of case_id_list (all if empty), each repeat times, one
    // at a time, and stores the run, updated after each case.
    // Returns {run_id, status, case_result_list}.
    .declareMethod("runEvaluation", function (case_id_list, repeat) {
      var gadget = this,
        job_list = [],
        case_result_list = [],
        run_id,
        run_doc;

      repeat = Math.min(Math.max(parseInt(repeat, 10) || 1, 1), 10);
      gadget.stop_requested = false;

      function runNext(index) {
        var job = job_list[index];
        if (!job || gadget.stop_requested) {
          return;
        }
        return gadget.notifyEvaluationProgress({
          state: "running",
          case_id: job.eval_case.id,
          repeat_index: job.repeat_index,
          repeat: repeat
        })
          .push(function () {
            return gadget.runCase(job.eval_case, job.repeat_index);
          })
          .push(function (case_result) {
            case_result_list.push(case_result);
            return gadget.storeRun(run_id, run_doc, case_result_list, "running");
          })
          .push(function () {
            var case_result = case_result_list[case_result_list.length - 1];
            return gadget.notifyEvaluationProgress({
              state: "done",
              case_id: job.eval_case.id,
              repeat_index: job.repeat_index,
              repeat: repeat,
              pass: case_result.pass,
              end_message: case_result.end_message
            });
          })
          .push(function () {
            return runNext(index + 1);
          });
      }

      return gadget.getCaseList()
        .push(function (case_list) {
          case_list.forEach(function (eval_case) {
            var i;
            if (case_id_list && case_id_list.length && case_id_list.indexOf(eval_case.id) === -1) {
              return;
            }
            for (i = 0; i < repeat; i += 1) {
              job_list.push({eval_case: eval_case, repeat_index: i});
            }
          });
          if (!job_list.length) {
            throw new Error("No case to run");
          }
          return gadget.getSettingList(["model", "baseUrl", "endpoint", "thinking", "max_loop_count"]);
        })
        .push(function (setting_list) {
          var date = new Date().toISOString();
          run_doc = {
            portal_type: RUN_PORTAL_TYPE,
            title: date.slice(0, 16).replace("T", " "),
            date: date,
            model: setting_list[0] || "",
            repeat: repeat,
            setting_dict: {
              base_url: setting_list[1] || "",
              endpoint: setting_list[2] || "",
              thinking: Boolean(setting_list[3]),
              max_loop_count: setting_list[4] || null
            }
          };
          return gadget.jio_post(Object.assign({status: "running"}, run_doc));
        })
        .push(function (id) {
          run_id = id;
          return runNext(0);
        })
        .push(function () {
          var status = gadget.stop_requested ? "stopped" : "done";
          return gadget.storeRun(run_id, run_doc, case_result_list, status)
            .push(function () {
              return {run_id: run_id, status: status, case_result_list: case_result_list};
            });
        }, function (error) {
          if (!run_id) {
            throw error;
          }
          return gadget.storeRun(run_id, run_doc, case_result_list, "failed")
            .push(function () {
              throw error;
            });
        });
    });
}(window, document, rJS, RSVP));
