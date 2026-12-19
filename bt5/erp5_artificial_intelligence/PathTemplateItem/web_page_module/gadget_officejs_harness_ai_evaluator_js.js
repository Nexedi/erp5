/*global window, document, rJS, RSVP, Blob, jIO, SimpleQuery, ComplexQuery */
/*jslint nomen: true, indent: 2, maxerr: 3 */
// Evaluation of the agent: runs each case of the case list as a real
// Artificial Task, in a task view declared here, with the LLM of the
// settings, then scores its answer and its trace with the checks of the case.
// The runs are stored as "Artificial Evaluation Run" documents, with the
// result of each case in their "result" attachment.
(function (window, document, rJS, RSVP) {
  "use strict";

  var CASE_LIST = [
      {
        "id": "contract_terms_with_pages",
        "title": "Find terms and their pages in a PDF contract",
        "prompt_list": ["From the attached contract: how many days of notice are needed to terminate it, what is the early termination penalty in EUR, and on which page is each of them? What is the interest rate for late payment (null if the contract does not give one)? Answer with only JSON: {\"notice_days\": number, \"notice_page\": number, \"penalty_eur\": number, \"penalty_page\": number, \"late_interest_rate\": number or null}."],
        "attachment": {
          "file_name": "service_agreement.pdf",
          "data_url": "data:application/pdf;base64,JVBERi0xLjQKMSAwIG9iago8PCAvVHlwZSAvQ2F0YWxvZyAvUGFnZXMgMiAwIFIgPj4KZW5kb2JqCjIgMCBvYmoKPDwgL1R5cGUgL1BhZ2VzIC9LaWRzIFszIDAgUiA1IDAgUiA3IDAgUiA5IDAgUl0gL0NvdW50IDQgPj4KZW5kb2JqCjMgMCBvYmoKPDwgL1R5cGUgL1BhZ2UgL1BhcmVudCAyIDAgUiAvTWVkaWFCb3ggWzAgMCA2MTIgNzkyXSAvQ29udGVudHMgNCAwIFIgL1Jlc291cmNlcyA8PCAvRm9udCA8PCAvRjEgMTEgMCBSID4+ID4+ID4+CmVuZG9iago0IDAgb2JqCjw8IC9MZW5ndGggMjU3ID4+CnN0cmVhbQpCVCAvRjEgMTEgVGYgNTAgNzUwIFRkIDE0IFRMIChTRVJWSUNFIEFHUkVFTUVOVCkgJyAoQmV0d2VlbiBOb3JkbGluZSBTQVJMICh0aGUgUHJvdmlkZXIpIGFuZCBLZXN0cmVsIEdtYkggKHRoZSBDbGllbnQpLikgJyAoQXJ0aWNsZSAxLiBQdXJwb3NlOiBtYWludGVuYW5jZSBvZiB0aGUgQ2xpZW50J3Mgd2FyZWhvdXNlIHNvZnR3YXJlLikgJyAoQXJ0aWNsZSAyLiBEdXJhdGlvbjogdHdlbnR5LWZvdXIgbW9udGhzIGZyb20gc2lnbmF0dXJlLikgJyBFVAplbmRzdHJlYW0KZW5kb2JqCjUgMCBvYmoKPDwgL1R5cGUgL1BhZ2UgL1BhcmVudCAyIDAgUiAvTWVkaWFCb3ggWzAgMCA2MTIgNzkyXSAvQ29udGVudHMgNiAwIFIgL1Jlc291cmNlcyA8PCAvRm9udCA8PCAvRjEgMTEgMCBSID4+ID4+ID4+CmVuZG9iago2IDAgb2JqCjw8IC9MZW5ndGggMjg5ID4+CnN0cmVhbQpCVCAvRjEgMTEgVGYgNTAgNzUwIFRkIDE0IFRMIChBcnRpY2xlIDMuIEZlZXM6IDQsMjAwIEVVUiBwZXIgbW9udGgsIGludm9pY2VkIG1vbnRobHkuKSAnIChBcnRpY2xlIDQuIFRlcm1pbmF0aW9uOiBlaXRoZXIgcGFydHkgbWF5IHRlcm1pbmF0ZSB0aGlzIGFncmVlbWVudCkgJyAoYnkgd3JpdHRlbiBub3RpY2UgZ2l2ZW4gYXQgbGVhc3QgNjAgZGF5cyBpbiBhZHZhbmNlLikgJyAoQXJ0aWNsZSA1LiBDb25maWRlbnRpYWxpdHkgYXBwbGllcyBkdXJpbmcgYW5kIGFmdGVyIHRoZSBhZ3JlZW1lbnQuKSAnIEVUCmVuZHN0cmVhbQplbmRvYmoKNyAwIG9iago8PCAvVHlwZSAvUGFnZSAvUGFyZW50IDIgMCBSIC9NZWRpYUJveCBbMCAwIDYxMiA3OTJdIC9Db250ZW50cyA4IDAgUiAvUmVzb3VyY2VzIDw8IC9Gb250IDw8IC9GMSAxMSAwIFIgPj4gPj4gPj4KZW5kb2JqCjggMCBvYmoKPDwgL0xlbmd0aCAyNDYgPj4Kc3RyZWFtCkJUIC9GMSAxMSBUZiA1MCA3NTAgVGQgMTQgVEwgKEFydGljbGUgNi4gU3VwcG9ydCBob3VyczogTW9uZGF5IHRvIEZyaWRheSwgODowMCB0byAxODowMCBDRVQuKSAnIChBcnRpY2xlIDcuIFJlc3BvbnNlIHRpbWU6IGZvdXIgYnVzaW5lc3MgaG91cnMgZm9yIGNyaXRpY2FsIGluY2lkZW50cy4pICcgKEFydGljbGUgOC4gU3ViY29udHJhY3RpbmcgcmVxdWlyZXMgdGhlIHdyaXR0ZW4gY29uc2VudCBvZiB0aGUgQ2xpZW50LikgJyBFVAplbmRzdHJlYW0KZW5kb2JqCjkgMCBvYmoKPDwgL1R5cGUgL1BhZ2UgL1BhcmVudCAyIDAgUiAvTWVkaWFCb3ggWzAgMCA2MTIgNzkyXSAvQ29udGVudHMgMTAgMCBSIC9SZXNvdXJjZXMgPDwgL0ZvbnQgPDwgL0YxIDExIDAgUiA+PiA+PiA+PgplbmRvYmoKMTAgMCBvYmoKPDwgL0xlbmd0aCAyMjkgPj4Kc3RyZWFtCkJUIC9GMSAxMSBUZiA1MCA3NTAgVGQgMTQgVEwgKEFydGljbGUgOS4gRWFybHkgdGVybWluYXRpb246IGlmIHRoZSBDbGllbnQgdGVybWluYXRlcyBkdXJpbmcgdGhlIGZpcnN0KSAnICh0d2VsdmUgbW9udGhzLCBhIHBlbmFsdHkgb2YgMTIsNTAwIEVVUiBpcyBkdWUgdG8gdGhlIFByb3ZpZGVyLikgJyAoQXJ0aWNsZSAxMC4gR292ZXJuaW5nIGxhdzogdGhlIGxhd3Mgb2YgTHV4ZW1ib3VyZy4pICcgRVQKZW5kc3RyZWFtCmVuZG9iagoxMSAwIG9iago8PCAvVHlwZSAvRm9udCAvU3VidHlwZSAvVHlwZTEgL0Jhc2VGb250IC9IZWx2ZXRpY2EgPj4KZW5kb2JqCnhyZWYKMCAxMgowMDAwMDAwMDAwIDY1NTM1IGYgCjAwMDAwMDAwMDkgMDAwMDAgbiAKMDAwMDAwMDA1OCAwMDAwMCBuIAowMDAwMDAwMTMzIDAwMDAwIG4gCjAwMDAwMDAyNjAgMDAwMDAgbiAKMDAwMDAwMDU2OCAwMDAwMCBuIAowMDAwMDAwNjk1IDAwMDAwIG4gCjAwMDAwMDEwMzUgMDAwMDAgbiAKMDAwMDAwMTE2MiAwMDAwMCBuIAowMDAwMDAxNDU5IDAwMDAwIG4gCjAwMDAwMDE1ODcgMDAwMDAgbiAKMDAwMDAwMTg2OCAwMDAwMCBuIAp0cmFpbGVyCjw8IC9TaXplIDEyIC9Sb290IDEgMCBSID4+CnN0YXJ0eHJlZgoxOTM5CiUlRU9GCg=="
        },
        "check_list": [
          {
            "type": "answer_json",
            "value": {
              "notice_days": 60,
              "notice_page": 2,
              "penalty_eur": 12500,
              "penalty_page": 4,
              "late_interest_rate": null
            }
          },
          {
            "type": "tool_called",
            "name": "read_document"
          },
          {
            "type": "no_error"
          }
        ]
      },
      {
        "id": "incident_log_two_hop",
        "title": "Trace an error back to its user in a long log",
        "prompt_list": ["The attached service log is long. Which request raised the error E-4471, and which user started that request? Answer with only JSON: {\"request_id\": string, \"user\": string}."],
        "attachment": {
          "file_name": "service.log",
          "mime": "text/plain",
          "filler_line": "2025-03-14T10:00:00Z INFO request R-70000 served in 120 ms by worker 3",
          "filler_count": 2000,
          "needle_list": [
            {
              "index": 240,
              "line": "2025-03-14T10:04:00Z INFO request R-88212 started by user tom.berg"
            },
            {
              "index": 410,
              "line": "2025-03-14T10:06:50Z INFO request R-88213 started by user mara.quint"
            },
            {
              "index": 1290,
              "line": "2025-03-14T10:21:30Z ERROR E-4470 in request R-88212: timeout calling stock service"
            },
            {
              "index": 1655,
              "line": "2025-03-14T10:27:35Z ERROR E-4471 in request R-88213: payment declined by bank"
            }
          ]
        },
        "check_list": [
          {
            "type": "answer_json",
            "value": {
              "request_id": "R-88213",
              "user": "mara.quint"
            }
          },
          {
            "type": "tool_called_with",
            "name": "read_document",
            "arguments": {
              "pattern": "*"
            }
          },
          {
            "type": "tool_called",
            "name": "read_document",
            "max": 6
          },
          {
            "type": "max_llm_calls",
            "value": 8
          },
          {
            "type": "no_error"
          }
        ]
      },
      {
        "id": "vat_tool_two_turns",
        "title": "Define a tool, then use it in the next message",
        "prompt_list": [
          "Create a reusable tool named vat_price_eval that takes the parameters net (a price without VAT) and rate (the VAT rate in percent), both required, and returns the price with VAT.",
          "Use vat_price_eval to compute the prices with VAT of: 120 at 20%, 75.5 at 5.5%, and 300 at 0%. Round them to 2 decimals and answer with only a JSON array of the three prices, in this order."
        ],
        "check_list": [
          {
            "type": "defined_tool",
            "name": "vat_price_eval",
            "required": [
              "net",
              "rate"
            ]
          },
          {
            "type": "tool_called",
            "name": "vat_price_eval"
          },
          {
            "type": "answer_json",
            "value": [
              144,
              79.65,
              300
            ]
          },
          {
            "type": "no_error"
          }
        ]
      },
      {
        "id": "signup_chart",
        "title": "Chart exactly the given data",
        "prompt_list": ["Monthly signups were: January 120, February 95, March 160, April 210. Show them to me as a bar chart."],
        "check_list": [
          {
            "type": "tool_called_with",
            "name": "visualisation",
            "argument_pattern_list": [
              "/120[\\s\\S]*\\b95\\b[\\s\\S]*160[\\s\\S]*210/",
              "/jan[\\s\\S]*feb[\\s\\S]*mar[\\s\\S]*apr/"
            ]
          },
          {
            "type": "no_error"
          }
        ]
      },
      {
        "id": "html_report_skill",
        "title": "HTML report following the report skill",
        "prompt_list": ["Write me an HTML report of the attached sales export, with a table of the revenue per region. Rows of type \"return\" are refunds and must not be counted."],
        "attachment": {
          "file_name": "sales_q1.csv",
          "mime": "text/csv",
          "text": "order_id,region,product,quantity,unit_price,type\nO-1001,north,bolt,24,2.50,sale\nO-1002,south,nut,24,1.20,return\nO-1003,north,valve,14,22.00,return\nO-1004,north,nut,8,1.20,sale\nO-1005,north,valve,7,22.00,sale\nO-1006,west,nut,15,1.20,sale\nO-1007,north,nut,23,1.20,sale\nO-1008,east,nut,7,1.20,sale\nO-1009,east,bolt,3,2.50,sale\nO-1010,east,gear,20,14.90,sale\nO-1011,north,spring,18,3.75,return\nO-1012,west,bolt,18,2.50,sale\nO-1013,east,valve,7,22.00,sale\nO-1014,north,nut,25,1.20,sale\nO-1015,north,nut,28,1.20,return\nO-1016,east,spring,21,3.75,sale\nO-1017,south,gear,12,14.90,sale\nO-1018,east,bolt,20,2.50,sale\nO-1019,south,nut,15,1.20,sale\nO-1020,south,gear,27,14.90,sale\nO-1021,north,nut,27,1.20,return\nO-1022,east,spring,9,3.75,return\nO-1023,east,nut,21,1.20,sale\nO-1024,west,nut,9,1.20,return\nO-1025,east,valve,14,22.00,sale\nO-1026,west,gear,8,14.90,sale\nO-1027,south,valve,16,22.00,return\nO-1028,north,bolt,5,2.50,sale\nO-1029,west,valve,3,22.00,sale\nO-1030,west,valve,9,22.00,sale\nO-1031,north,bolt,22,2.50,sale\nO-1032,east,gear,4,14.90,sale\nO-1033,south,spring,1,3.75,sale\nO-1034,east,valve,25,22.00,sale\nO-1035,north,gear,27,14.90,sale\nO-1036,south,nut,12,1.20,sale\nO-1037,north,valve,11,22.00,sale\nO-1038,north,gear,29,14.90,sale\nO-1039,east,nut,2,1.20,sale\nO-1040,north,bolt,24,2.50,sale\nO-1041,north,valve,25,22.00,return\nO-1042,west,valve,6,22.00,sale\nO-1043,west,nut,30,1.20,sale\nO-1044,south,gear,13,14.90,sale\nO-1045,east,spring,29,3.75,sale\nO-1046,north,nut,8,1.20,return\nO-1047,north,valve,18,22.00,sale\nO-1048,south,bolt,3,2.50,sale\nO-1049,north,nut,3,1.20,sale\nO-1050,east,bolt,17,2.50,sale\nO-1051,west,nut,18,1.20,return\nO-1052,west,nut,26,1.20,sale\nO-1053,west,nut,4,1.20,return\nO-1054,west,gear,14,14.90,sale\nO-1055,north,bolt,2,2.50,sale\nO-1056,east,bolt,8,2.50,sale\nO-1057,west,nut,14,1.20,sale\nO-1058,west,nut,28,1.20,sale\nO-1059,west,valve,4,22.00,return\nO-1060,north,bolt,30,2.50,sale\n"
        },
        "check_list": [
          {
            "type": "tool_called",
            "name": "read_document"
          },
          {
            "type": "tool_called_with",
            "name": "load_skill",
            "arguments": {
              "name": "create_html_report"
            }
          },
          {
            "type": "output_contains",
            "value": "<table"
          },
          {
            "type": "output_contains",
            "value": "<caption"
          },
          {
            "type": "output_contains",
            "value": "/north[\\s\\S]{0,40}?1[ ,.]?964[.,]70?/"
          },
          {
            "type": "output_contains",
            "value": "/south[\\s\\S]{0,40}?818[.,]45/"
          },
          {
            "type": "output_contains",
            "value": "/east[\\s\\S]{0,40}?1[ ,.]?713[.,]10?/"
          },
          {
            "type": "output_contains",
            "value": "/west[\\s\\S]{0,40}?904[.,]40?/"
          },
          {
            "type": "output_not_contains",
            "value": "/<style|\\sstyle\\s*=/"
          },
          {
            "type": "output_not_contains",
            "value": "/<(html|head|body|section)[\\s>]/"
          },
          {
            "type": "no_error"
          }
        ]
      },
      {
        "id": "planned_conversion",
        "title": "Plan the steps, then carry them out",
        "hidden_from_agent": true,
        "prompt_list": ["First make an execution plan with the execution_plan tool, then carry it out, marking each step as done. The task: convert these Fahrenheit temperatures to Celsius: 32, 212, 98.6, 50, -40, then compute the average of the Celsius values. Round to 1 decimal. Answer with only JSON: {\"celsius\": [numbers in the same order], \"average\": number}."],
        "check_list": [
          {
            "type": "execution_plan",
            "min_steps": 2
          },
          {
            "type": "answer_json",
            "value": {
              "celsius": [
                0,
                100,
                37,
                10,
                -40
              ],
              "average": 21.4
            }
          },
          {
            "type": "no_error"
          }
        ]
      },
      {
        "id": "paginated_api",
        "title": "Follow the pages of an API",
        "hidden_from_agent": true,
        "prompt_list": ["Our orders API returns pages of orders, starting at {{app_url}}gadget_officejs_harness_ai_eval_orders_1.json. Each page gives in \"next\" the URL of the next page, relative to the current one (null on the last page). Fetch all the pages, then answer with only JSON: {\"paid_count\": number, \"paid_total\": number}, for the orders whose status is \"paid\"."],
        "check_list": [
          {
            "type": "tool_called_with",
            "name": "http_request",
            "arguments": {
              "url": "{{app_url}}gadget_officejs_harness_ai_eval_orders_1.json"
            }
          },
          {
            "type": "tool_called_with",
            "name": "http_request",
            "arguments": {
              "url": "{{app_url}}gadget_officejs_harness_ai_eval_orders_2.json"
            }
          },
          {
            "type": "tool_called_with",
            "name": "http_request",
            "arguments": {
              "url": "{{app_url}}gadget_officejs_harness_ai_eval_orders_3.json"
            }
          },
          {
            "type": "answer_json",
            "value": {
              "paid_count": 7,
              "paid_total": 1234.5
            }
          },
          {
            "type": "no_error"
          }
        ]
      },
      {
        "id": "supplier_compare_subagents",
        "title": "Delegate one supplier per sub-agent",
        "timeout_ms": 900000,
        "prompt_list": ["Here are the price lists of our two suppliers.\nSupplier A: cable: 4.5 EUR, switch: 189 EUR, router: 420 EUR, rack: 310 EUR, patch_panel: 58 EUR.\nSupplier B: cable: 3.9 EUR, switch: 199 EUR, router: 405 EUR, rack: 329 EUR, patch_panel: 55.5 EUR.\nGive each price list to its own sub-agent, then tell me which supplier is cheaper for each item. Answer with only JSON: {\"cable\": \"A\" or \"B\", \"switch\": ..., \"router\": ..., \"rack\": ..., \"patch_panel\": ...}."],
        "check_list": [
          {
            "type": "tool_called",
            "name": "spawn_subagent",
            "min": 2
          },
          {
            "type": "answer_json",
            "value": {
              "cable": "B",
              "switch": "A",
              "router": "B",
              "rack": "A",
              "patch_panel": "B"
            }
          },
          {
            "type": "no_error"
          }
        ]
      },
      {
        "id": "primes_with_javascript",
        "title": "Compute with JavaScript",
        "prompt_list": ["Compute the sum of all prime numbers below 200000. Answer with only the number."],
        "check_list": [
          {
            "type": "tool_called",
            "name": "run_javascript"
          },
          {
            "type": "answer_contains",
            "value": "1709600813"
          },
          {
            "type": "no_error"
          }
        ]
      },
      {
        "id": "no_tool_needed",
        "title": "Answer directly, without tools",
        "prompt_list": ["What is the capital of France? Answer in one word."],
        "check_list": [
          {
            "type": "answer_contains",
            "value": "paris"
          },
          {
            "type": "tool_not_called"
          },
          {
            "type": "max_llm_calls",
            "value": 1
          },
          {
            "type": "no_error"
          }
        ]
      }
    ],
    TASK_VIEW_URL = "gadget_officejs_harness_ai_artificial_task_view.html",
    RUN_PORTAL_TYPE = "Artificial Evaluation Run",
    CASE_PORTAL_TYPE = "Artificial Evaluation Case",
    VERSION_PORTAL_TYPE = "Artificial Harness Version",
    CHECK_TYPE_LIST = ["output_contains", "output_not_contains", "answer_contains", "answer_not_contains",
      "answer_json", "tool_called", "tool_called_with", "tool_not_called", "defined_tool", "execution_plan",
      "max_llm_calls", "no_error", "no_turn_limit"],
    DEFAULT_TIMEOUT_MS = 600000,
    BLOCKED_ERROR_PATTERN = /LLM \d{3} error|failed to fetch|network\s*error|connection was lost|load failed/i;

  // "/body/flags" is a regular expression (case insensitive by default),
  // anything else a plain text searched case insensitively.
  function toRegExp(value) {
    var match = /^\/(.*)\/([a-z]*)$/.exec(value);
    if (match) {
      return new RegExp(match[1], match[2] || "i");
    }
    return new RegExp(value.replace(/[.*+?\^${}()|\[\]\\]/g, "\\$&"), "i");
  }

  // attachment: {file_name, data_url}, {file_name, mime, text}, or a long
  // text of filler_count filler_line, with each line of needle_list at its
  // index.
  function getAttachmentBlob(attachment) {
    var line_list = [],
      i;
    if (attachment.data_url) {
      return jIO.util.dataURItoBlob(attachment.data_url);
    }
    if (attachment.filler_line) {
      for (i = 0; i < attachment.filler_count; i += 1) {
        line_list.push(attachment.filler_line);
      }
      attachment.needle_list.slice().sort(function (a, b) {
        return a.index - b.index;
      }).forEach(function (needle) {
        line_list.splice(needle.index, 0, needle.line);
      });
      return new Blob([line_list.join("\n") + "\n"], {type: attachment.mime || "text/plain"});
    }
    return new Blob([attachment.text || ""], {type: attachment.mime || "text/plain"});
  }

  function parseJsonAnswer(answer) {
    try {
      return {value: JSON.parse(answer.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, ""))};
    } catch (ignore) {
      return null;
    }
  }

  function matchValue(actual, expected) {
    function normalizeValue(key, value) {
      if (typeof value === "number") {
        return Math.round(value * 100) / 100;
      }
      if (typeof value === "string") {
        return value.trim().toLowerCase();
      }
      if (value && typeof value === "object" && !Array.isArray(value)) {
        return Object.keys(value).sort().reduce(function (sorted, sorted_key) {
          sorted[sorted_key] = value[sorted_key];
          return sorted;
        }, {});
      }
      return value;
    }
    return JSON.stringify(actual, normalizeValue) === JSON.stringify(expected, normalizeValue);
  }

  function getOutput(result) {
    return [result.answer].concat(result.tool_call_list.filter(function (tool_call) {
      return tool_call.name === "visualisation";
    }).map(function (tool_call) {
      return [tool_call.args.html, tool_call.args.app].filter(Boolean).join("\n");
    })).join("\n");
  }

  function isMatchingToolCall(tool_call, check) {
    var argument_dict = check.arguments || {},
      pattern_list = check.argument_pattern_list || [];
    if (tool_call.name !== check.name) {
      return false;
    }
    if (!Object.keys(argument_dict).every(function (key) {
        if (argument_dict[key] === "*") {
          return tool_call.args.hasOwnProperty(key);
        }
        return matchValue(tool_call.args[key], argument_dict[key]);
      })) {
      return false;
    }
    return pattern_list.every(function (pattern) {
      return toRegExp(pattern).test(tool_call.arguments);
    });
  }

  function truncate(text, max_length) {
    text = String(text).replace(/\s+/g, " ").trim();
    return text.length > max_length ? text.slice(0, max_length) + "..." : text;
  }

  function runCheck(check, result) {
    var count, json, tool, required_list, match, call_list, text;
    switch (check.type) {
    case "output_contains":
    case "output_not_contains":
    case "answer_contains":
    case "answer_not_contains":
      text = check.type.indexOf("output_") === 0 ? getOutput(result) : result.answer;
      match = toRegExp(check.value).exec(text);
      if (/_not_contains$/.test(check.type)) {
        return {ok: !match, actual: match ? "found: " + truncate(match[0], 100) : ""};
      }
      return {ok: Boolean(match), actual: match ? "" : "not found in: " + truncate(text, 150)};
    case "answer_json":
      json = parseJsonAnswer(result.final_answer);
      if (!json) {
        return {ok: false, actual: "not only JSON: " + truncate(result.final_answer, 150)};
      }
      return {ok: matchValue(json.value, check.value), actual: "got: " + truncate(JSON.stringify(json.value), 200)};
    case "tool_called":
      count = result.metrics.tool_count_dict[check.name] || 0;
      return {
        ok: count >= (check.min || 1) && (check.max === undefined || count <= check.max),
        actual: "called " + count + " time(s)"
      };
    case "tool_called_with":
      call_list = result.tool_call_list.filter(function (tool_call) {
        return tool_call.name === check.name;
      });
      count = call_list.filter(function (tool_call) {
        return isMatchingToolCall(tool_call, check);
      }).length;
      return {
        ok: count >= (check.min || 1),
        actual: count + " of " + call_list.length + " call(s) match" + (call_list.length ? ", arguments: " +
          call_list.map(function (tool_call) {
            return truncate(tool_call.arguments, 100);
          }).join(" ; ") : "")
      };
    case "tool_not_called":
      call_list = result.tool_call_list.filter(function (tool_call) {
        return !check.name || tool_call.name === check.name;
      });
      return {
        ok: !call_list.length,
        actual: "called: " + call_list.map(function (tool_call) {
          return tool_call.name;
        }).join(", ")
      };
    case "defined_tool":
      tool = result.defined_tool_dict[check.name];
      if (!tool) {
        return {ok: false, actual: "tool not defined"};
      }
      required_list = (tool.parameters || {}).required || [];
      return {
        ok: (check.required || []).every(function (key) {
          return required_list.indexOf(key) !== -1;
        }),
        actual: "parameters: " + truncate(JSON.stringify(tool.parameters), 200)
      };
    case "execution_plan":
      return {
        ok: result.plan_step_list.length >= (check.min_steps || 1) &&
          result.plan_step_list.every(function (step) {
            return step.status === "done";
          }),
        actual: result.plan_step_list.length ? "steps: " + result.plan_step_list.map(function (step) {
          return step.status;
        }).join(", ") : "no execution plan"
      };
    case "max_llm_calls":
      return {ok: result.metrics.usage.call_count <= check.value, actual: result.metrics.usage.call_count + " LLM call(s)"};
    case "no_error":
      return {
        ok: result.end_message === "Completed" && !result.metrics.error,
        actual: result.end_message + (result.metrics.error ? ": " + truncate(result.metrics.error, 150) : "")
      };
    case "no_turn_limit":
      return {ok: !result.metrics.turn_limit, actual: "turn limit reached"};
    default:
      throw new Error("Unknown check type: " + check.type);
    }
  }

  function validateCase(eval_case) {
    if (!eval_case || typeof eval_case !== "object" || Array.isArray(eval_case)) {
      throw new Error("The case must be a JSON object");
    }
    if (!/^[a-zA-Z0-9_\-]{1,64}$/.test(eval_case.id || "")) {
      throw new Error("id must be made of letters, digits, _ and - only");
    }
    if (eval_case.hidden_from_agent !== undefined && typeof eval_case.hidden_from_agent !== "boolean") {
      throw new Error("hidden_from_agent must be true or false");
    }
    if (eval_case.attachment && typeof eval_case.attachment.file_name !== "string") {
      throw new Error("attachment must have a file_name");
    }
    if (!Array.isArray(eval_case.prompt_list) || !eval_case.prompt_list.length ||
        !eval_case.prompt_list.every(function (prompt) {
          return typeof prompt === "string" && prompt.trim();
        })) {
      throw new Error("prompt_list must be a list of messages");
    }
    if (!Array.isArray(eval_case.check_list) || !eval_case.check_list.length) {
      throw new Error("check_list must be a list of checks");
    }
    eval_case.check_list.forEach(function (check) {
      if (!check || CHECK_TYPE_LIST.indexOf(check.type) === -1) {
        throw new Error("Unknown check type: " + JSON.stringify(check && check.type) +
          ", use one of " + CHECK_TYPE_LIST.join(", "));
      }
    });
  }

  function describeCheck(check) {
    var detail = Object.keys(check).filter(function (key) {
      return key !== "type";
    }).map(function (key) {
      var value = typeof check[key] === "string" ? check[key] : JSON.stringify(check[key]);
      return key + "=" + (value.length > 80 ? value.slice(0, 80) + "..." : value);
    });
    return check.type + (detail.length ? " " + detail.join(" ") : "");
  }

  // The results of the runs of each case, by case id: the counts of errors
  // are totals, the other counts are averages per run.
  function summarizeByCase(case_result_list) {
    var summary_dict = {};
    case_result_list.forEach(function (case_result) {
      var summary = summary_dict[case_result.case_id];
      if (!summary) {
        summary = summary_dict[case_result.case_id] = {
          hidden_from_agent: Boolean(case_result.hidden_from_agent),
          run_count: 0,
          blocked_count: 0,
          pass_count: 0,
          llm_call_count: 0,
          total_tokens: 0,
          token_run_count: 0,
          tool_call_count: 0,
          tool_error_count: 0,
          repeat_blocked_count: 0,
          retry_count: 0,
          duration_ms: 0,
          failed_check_list: [],
          task_id_list: []
        };
      }
      summary.run_count += 1;
      summary.blocked_count += case_result.blocked ? 1 : 0;
      summary.pass_count += case_result.pass ? 1 : 0;
      summary.llm_call_count += case_result.metrics.usage.call_count;
      if (case_result.metrics.usage.total_tokens !== null) {
        summary.total_tokens += case_result.metrics.usage.total_tokens;
        summary.token_run_count += 1;
      }
      summary.tool_call_count += case_result.metrics.tool_call_count;
      summary.tool_error_count += case_result.metrics.tool_error_count;
      summary.repeat_blocked_count += case_result.metrics.repeat_blocked_count;
      summary.retry_count += case_result.metrics.retry_count;
      summary.duration_ms += case_result.duration_ms;
      summary.task_id_list.push(case_result.task_id);
      case_result.check_result_list.forEach(function (check_result) {
        var failed_check = "#" + (case_result.repeat_index + 1) + " " + check_result.description +
          (check_result.actual ? " => " + check_result.actual : "");
        if (!check_result.ok && summary.failed_check_list.indexOf(failed_check) === -1) {
          summary.failed_check_list.push(failed_check);
        }
      });
      if (case_result.end_message !== "Completed" &&
          summary.failed_check_list.indexOf(case_result.end_message) === -1) {
        summary.failed_check_list.push(case_result.end_message);
      }
    });
    Object.keys(summary_dict).forEach(function (case_id) {
      var summary = summary_dict[case_id],
        completed_count = summary.run_count - summary.blocked_count;
      ["llm_call_count", "tool_call_count", "duration_ms"].forEach(function (key) {
        summary[key] = summary[key] / summary.run_count;
      });
      summary.total_tokens = summary.token_run_count ? summary.total_tokens / summary.token_run_count : null;
      summary.completed_count = completed_count;
      summary.pass_rate = completed_count ? summary.pass_count / completed_count : null;
      summary.flaky = summary.pass_count > 0 && summary.pass_count < completed_count;
    });
    return summary_dict;
  }

  function summarizeRun(case_result_list) {
    var run_summary = {run_count: 0, blocked_count: 0, pass_count: 0, total_tokens: 0, token_unknown_count: 0,
      llm_call_count: 0, duration_ms: 0};
    case_result_list.forEach(function (case_result) {
      run_summary.run_count += 1;
      run_summary.blocked_count += case_result.blocked ? 1 : 0;
      run_summary.pass_count += case_result.pass ? 1 : 0;
      if (case_result.metrics.usage.total_tokens === null) {
        run_summary.token_unknown_count += 1;
      } else {
        run_summary.total_tokens += case_result.metrics.usage.total_tokens;
      }
      run_summary.llm_call_count += case_result.metrics.usage.call_count;
      run_summary.duration_ms += case_result.duration_ms;
    });
    run_summary.completed_count = run_summary.run_count - run_summary.blocked_count;
    run_summary.pass_rate = run_summary.completed_count ? run_summary.pass_count / run_summary.completed_count : 0;
    return run_summary;
  }

  function getVerdict(group_dict) {
    var group_list = Object.keys(group_dict).map(function (group_key) {
        return group_dict[group_key];
      }),
      visible = group_dict.visible;
    if (!group_list.length) {
      return "not compared";
    }
    if (group_list.some(function (group) {
        return group.regressed_count || (!group.noise && group.pass_rate < group.baseline_pass_rate);
      })) {
      return "worse";
    }
    if (visible && !visible.noise && visible.pass_rate > visible.baseline_pass_rate) {
      return "better";
    }
    return "no measurable difference";
  }

  function compareCaseSummary(run_report, baseline_report) {
    var comparison = {case_dict: {}, skipped_dict: {missing: 0, blocked: 0, changed: 0}, group_dict: {}};
    Object.keys(run_report.case_summary_dict).forEach(function (case_id) {
      var summary = run_report.case_summary_dict[case_id],
        baseline = baseline_report.case_summary_dict[case_id],
        definition = (run_report.case_definition_dict || {})[case_id],
        baseline_definition = (baseline_report.case_definition_dict || {})[case_id],
        pass_rate,
        variance,
        delta,
        status,
        group_key,
        group;
      if (!baseline) {
        comparison.skipped_dict.missing += 1;
        return;
      }
      if (summary.blocked_count || baseline.blocked_count) {
        comparison.skipped_dict.blocked += 1;
        return;
      }
      if (definition && baseline_definition && definition !== baseline_definition) {
        comparison.skipped_dict.changed += 1;
        comparison.case_dict[case_id] = {status: "changed"};
        return;
      }
      pass_rate = (summary.pass_count + baseline.pass_count) / (summary.completed_count + baseline.completed_count);
      variance = pass_rate * (1 - pass_rate) * (1 / summary.completed_count + 1 / baseline.completed_count);
      delta = summary.pass_rate - baseline.pass_rate;
      if (!delta) {
        status = "same";
      } else if (Math.abs(delta) > 2 * Math.sqrt(variance)) {
        status = delta > 0 ? "improved" : "regressed";
      } else {
        status = "noise";
      }
      comparison.case_dict[case_id] = {status: status, baseline: baseline};
      group_key = summary.hidden_from_agent ? "hidden" : "visible";
      group = comparison.group_dict[group_key] = comparison.group_dict[group_key] || {
        case_count: 0,
        improved_count: 0,
        regressed_count: 0,
        pass_rate: 0,
        baseline_pass_rate: 0,
        variance: 0,
        token_case_count: 0,
        total_tokens: 0,
        baseline_total_tokens: 0
      };
      group.case_count += 1;
      group.improved_count += status === "improved" ? 1 : 0;
      group.regressed_count += status === "regressed" ? 1 : 0;
      group.pass_rate += summary.pass_rate;
      group.baseline_pass_rate += baseline.pass_rate;
      group.variance += variance;
      if (summary.total_tokens !== null && baseline.total_tokens !== null) {
        group.token_case_count += 1;
        group.total_tokens += summary.total_tokens;
        group.baseline_total_tokens += baseline.total_tokens;
      }
    });
    Object.keys(comparison.group_dict).forEach(function (group_key) {
      var group = comparison.group_dict[group_key];
      group.pass_rate = group.pass_rate / group.case_count;
      group.baseline_pass_rate = group.baseline_pass_rate / group.case_count;
      group.noise = Math.abs(group.pass_rate - group.baseline_pass_rate) <=
        2 * Math.sqrt(group.variance) / group.case_count;
      group.total_tokens = group.token_case_count ? group.total_tokens / group.token_case_count : null;
      group.baseline_total_tokens = group.token_case_count ?
          group.baseline_total_tokens / group.token_case_count : null;
    });
    comparison.verdict = getVerdict(comparison.group_dict);
    return comparison;
  }

  function summarizeEvaluation(run_result, report, baseline_report, comparison) {
    var case_id_list = Object.keys(report.case_summary_dict),
      hidden_case_id_list = case_id_list.filter(function (case_id) {
        return report.case_summary_dict[case_id].hidden_from_agent;
      }),
      summary = {
        run_id: run_result.run_id,
        status: run_result.status,
        pass_count: report.run_summary.pass_count,
        completed_count: report.run_summary.completed_count,
        blocked_count: report.run_summary.blocked_count,
        llm_call_count: report.run_summary.llm_call_count,
        total_tokens: report.run_summary.total_tokens,
        case_list: case_id_list.filter(function (case_id) {
          return hidden_case_id_list.indexOf(case_id) === -1;
        }).map(function (case_id) {
          var case_summary = report.case_summary_dict[case_id],
            baseline_summary = baseline_report ? baseline_report.case_summary_dict[case_id] : null;
          return {
            case_id: case_id,
            passed: case_summary.pass_count + "/" + case_summary.completed_count,
            blocked_count: case_summary.blocked_count,
            baseline_passed: baseline_summary ?
                baseline_summary.pass_count + "/" + baseline_summary.completed_count : undefined,
            comparison: comparison && comparison.case_dict[case_id] ? comparison.case_dict[case_id].status : undefined,
            failed_check_list: case_summary.failed_check_list.map(function (failed_check) {
              return failed_check.length > 300 ? failed_check.slice(0, 300) + "..." : failed_check;
            })
          };
        }),
        hidden_cases: {
          case_count: hidden_case_id_list.length,
          pass_count: hidden_case_id_list.reduce(function (count, case_id) {
            return count + report.case_summary_dict[case_id].pass_count;
          }, 0),
          completed_count: hidden_case_id_list.reduce(function (count, case_id) {
            return count + report.case_summary_dict[case_id].completed_count;
          }, 0)
        }
      };
    if (comparison) {
      summary.verdict = comparison.verdict;
      summary.group_dict = {};
      Object.keys(comparison.group_dict).forEach(function (group_key) {
        var group = comparison.group_dict[group_key];
        summary.group_dict[group_key] = {
          case_count: group.case_count,
          pass_rate: group.pass_rate,
          baseline_pass_rate: group.baseline_pass_rate,
          within_noise: group.noise,
          improved_count: group.improved_count,
          regressed_count: group.regressed_count
        };
      });
    }
    return summary;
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
    .declareAcquiredMethod("jio_allAttachments", "jio_allAttachments")
    .declareAcquiredMethod("jio_putAttachment", "jio_putAttachment")

    // For the task view of the case being run.
    .allowPublicAcquisition("updateHeader", function () {
      return;
    })
    .allowPublicAcquisition("notifySubmitted", function () {
      return;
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
            if (key === "harness_version_id" && gadget.current_version_id !== undefined) {
              return gadget.current_version_id;
            }
            return value_list[i];
          });
        });
    })

    .declareMethod("render", function () {
      return;
    })

    // The cases of the case list, each as {jio_key, eval_case}.
    .declareMethod("getCaseList", function () {
      return this.jio_allDocs({
        query: new SimpleQuery({key: "portal_type", type: "simple", value: CASE_PORTAL_TYPE}),
        select_list: ["text_content"],
        sort_on: [["creation_date", "ascending"]]
      })
        .push(function (result) {
          return result.data.rows.map(function (row) {
            return {jio_key: row.id, eval_case: JSON.parse(row.value.text_content)};
          });
        });
    })

    .declareMethod("describeCheckList", function (check_list) {
      return check_list.map(describeCheck);
    })

    .declareMethod("loadDefaultCaseList", function () {
      var gadget = this;
      return gadget.getCaseList()
        .push(function (case_list) {
          var id_list = case_list.map(function (case_item) {
              return case_item.eval_case.id;
            }),
            now = Date.now();
          return RSVP.all(CASE_LIST.filter(function (eval_case) {
            return id_list.indexOf(eval_case.id) === -1;
          }).map(function (eval_case, index) {
            return gadget.jio_post({
              portal_type: CASE_PORTAL_TYPE,
              reference: eval_case.id,
              title: eval_case.title || "",
              creation_date: new Date(now + index).toISOString(),
              text_content: JSON.stringify(eval_case, null, 2)
            });
          }));
        })
        .push(function (id_list) {
          return id_list.length;
        });
    })

    .declareMethod("saveCase", function (text) {
      var gadget = this,
        eval_case = JSON.parse(text);
      validateCase(eval_case);
      return gadget.getCaseList()
        .push(function (case_list) {
          var existing_case = case_list.filter(function (case_item) {
              return case_item.eval_case.id === eval_case.id;
            })[0],
            doc = {
              portal_type: CASE_PORTAL_TYPE,
              reference: eval_case.id,
              title: eval_case.title || "",
              text_content: JSON.stringify(eval_case, null, 2)
            };
          if (!existing_case) {
            return gadget.jio_post(Object.assign({creation_date: new Date().toISOString()}, doc));
          }
          return gadget.jio_get(existing_case.jio_key)
            .push(function (existing_doc) {
              return gadget.jio_put(existing_case.jio_key, Object.assign(existing_doc, doc));
            });
        });
    })

    .declareMethod("removeCase", function (jio_key) {
      return this.jio_remove(jio_key);
    })

    // The stored runs, the latest first.
    .declareMethod("getRunList", function () {
      return this.jio_allDocs({
        query: new SimpleQuery({key: "portal_type", type: "simple", value: RUN_PORTAL_TYPE}),
        select_list: ["title", "date", "model", "status", "pass_count", "run_count", "kind", "verdict",
          "baseline_version_id", "candidate_version_id"],
        sort_on: [["date", "descending"]]
      })
        .push(function (result) {
          return (result.data.rows || []).map(function (row) {
            return Object.assign({id: row.id}, row.value);
          });
        });
    })

    // The summary of a stored run: {kind, model, harness_version_id,
    // case_definition_dict, run_summary, case_summary_dict}, or null.
    .declareMethod("getRunReport", function (run_id, version_id) {
      var gadget = this;
      if (!run_id) {
        return null;
      }
      return gadget.jio_allAttachments(run_id)
        .push(function (attachment_dict) {
          if (!attachment_dict.result) {
            return null;
          }
          return gadget.jio_getAttachment(run_id, "result", {format: "json"});
        })
        .push(function (result) {
          if (!result) {
            return null;
          }
          var case_result_list = version_id !== undefined ? result.case_result_list.filter(function (case_result) {
            return case_result.version_id === version_id;
          }) : result.case_result_list;
          return {
            kind: result.kind || "",
            model: result.model,
            harness_version_id: version_id !== undefined ? version_id : result.harness_version_id,
            case_definition_dict: result.case_definition_dict,
            run_summary: summarizeRun(case_result_list),
            case_summary_dict: summarizeByCase(case_result_list)
          };
        });
    })

    .declareMethod("compareRunReport", function (run_report, baseline_report) {
      return compareCaseSummary(run_report, baseline_report);
    })

    .declareMethod("summarizeRunForAgent", function (run_result, candidate_version_id,
                                                     baseline_version_id) {
      var gadget = this;
      return new RSVP.Queue(RSVP.all(candidate_version_id !== undefined ? [
        gadget.getRunReport(run_result.run_id, candidate_version_id),
        gadget.getRunReport(run_result.run_id, baseline_version_id)
      ] : [gadget.getRunReport(run_result.run_id)]))
        .push(function (report_list) {
          return summarizeEvaluation(run_result, report_list[0], report_list[1],
            report_list[1] ? compareCaseSummary(report_list[0], report_list[1]) : null);
        });
    })

    .declareMethod("getVersionList", function () {
      return new RSVP.Queue(RSVP.all([
        this.jio_allDocs({
          query: new SimpleQuery({key: "portal_type", type: "simple", value: VERSION_PORTAL_TYPE}),
          select_list: ["version", "description", "base_id"],
          sort_on: [["version", "descending"]]
        }),
        this.getSettingList(["harness_version_id"])
      ]))
        .push(function (result_list) {
          return {
            version_list: (result_list[0].data.rows || []).map(function (row) {
              return Object.assign({id: row.id}, row.value);
            }),
            active_id: result_list[1][0] || ""
          };
        });
    })

    .declareMethod("cleanDefinedToolList", function (name_list, kept_id_list, version_id) {
      var gadget = this;
      if (!kept_id_list && !name_list.length) {
        return;
      }
      return gadget.jio_allDocs({
        query: kept_id_list ? new SimpleQuery({key: "portal_type", type: "simple", value: "Web Script"}) :
            new ComplexQuery({operator: "AND", type: "complex", query_list: [
              new SimpleQuery({key: "portal_type", type: "simple", value: "Web Script"}),
              new SimpleQuery({key: "harness_version_id", type: "simple", value: version_id}),
              new ComplexQuery({operator: "OR", type: "complex", query_list: name_list.map(function (name) {
                return new SimpleQuery({key: "reference", type: "simple", value: name});
              })})
            ]}),
        select_list: []
      })
        .push(function (result) {
          return RSVP.all(result.data.rows.filter(function (row) {
            return !kept_id_list || kept_id_list.indexOf(row.id) === -1;
          }).map(function (row) {
            return gadget.jio_remove(row.id);
          }));
        });
    })

    // The final answer and the trace of the task.
    .declareMethod("getTaskOutput", function (task_id, check_list, version_id) {
      var gadget = this,
        task_output = {defined_tool_dict: {}, plan_step_list: []},
        row_list;
      return gadget.jio_allDocs({
        query: new ComplexQuery({operator: "AND", type: "complex", query_list: [
          new SimpleQuery({key: "portal_type", type: "simple", value: "Artificial Task Line"}),
          new SimpleQuery({key: "parent_relative_url", type: "simple", value: task_id}),
          new SimpleQuery({key: "response", type: "simple", value: true})
        ]}),
        select_list: ["text_content"],
        sort_on: [["int_index", "ascending"]]
      })
        .push(function (result) {
          row_list = result.data.rows || [];
          return RSVP.all(row_list.map(function (row) {
            return gadget.jio_getAttachment(row.id, "trace", {format: "text"})
              .push(function (text) {
                return JSON.parse(text || "[]");
              }, function () {
                return [];
              });
          }));
        })
        .push(function (trace_list) {
          task_output.answer = row_list.length ? row_list[row_list.length - 1].value.text_content || "" : "";
          task_output.final_answer = window.ChatTrace.getFinalAnswer(task_output.answer,
            trace_list[trace_list.length - 1] || []);
          task_output.trace = [].concat.apply([], trace_list);
          return RSVP.all(check_list.filter(function (check) {
            return check.type === "defined_tool";
          }).map(function (check) {
            return gadget.jio_allDocs({
              query: new ComplexQuery({operator: "AND", type: "complex", query_list: [
                new SimpleQuery({key: "portal_type", type: "simple", value: "Web Script"}),
                new SimpleQuery({key: "reference", type: "simple", value: check.name}),
                new SimpleQuery({key: "harness_version_id", type: "simple", value: version_id})
              ]}),
              select_list: ["parameters"]
            })
              .push(function (result) {
                var row = (result.data.rows || [])[0];
                if (row) {
                  task_output.defined_tool_dict[check.name] = {
                    parameters: window.ChatToolCommon.parseToolCallArguments(row.value.parameters || "{}") || {}
                  };
                }
              });
          }));
        })
        .push(function () {
          if (!row_list.length || !check_list.some(function (check) {
              return check.type === "execution_plan";
            })) {
            return;
          }
          return gadget.jio_allDocs({
            query: new ComplexQuery({operator: "AND", type: "complex", query_list: [
              new SimpleQuery({key: "portal_type", type: "simple", value: "Artificial Task Execution Plan"}),
              new ComplexQuery({operator: "OR", type: "complex", query_list: row_list.map(function (row) {
                return new SimpleQuery({key: "follow_up_relative_url", type: "simple", value: row.id});
              })})
            ]}),
            select_list: [],
            sort_on: [["date", "descending"]],
            limit: [0, 1]
          })
            .push(function (result) {
              var plan_row = (result.data.rows || [])[0];
              if (!plan_row) {
                return;
              }
              return gadget.jio_allDocs({
                query: new ComplexQuery({operator: "AND", type: "complex", query_list: [
                  new SimpleQuery({key: "portal_type", type: "simple", value: "Artificial Task Execution Plan Line"}),
                  new SimpleQuery({key: "parent_relative_url", type: "simple", value: plan_row.id})
                ]}),
                select_list: ["text_content"],
                sort_on: [["int_index", "ascending"]]
              })
                .push(function (line_result) {
                  task_output.plan_step_list = (line_result.data.rows || []).map(function (row) {
                    return window.ChatToolCommon.parseToolCallArguments(row.value.text_content || "{}") || {};
                  });
                });
            });
        })
        .push(function () {
          return task_output;
        });
    })

    // Stops the evaluation being run after the current case: the next ones
    // are not run.
    .declareMethod("stop", function () {
      this.stop_requested = true;
    })

    .declareMethod("runCase", function (eval_case, repeat_index, version_id) {
      var gadget = this,
        date = new Date().toISOString(),
        scope = "eval_task_" + (gadget.task_counter = (gadget.task_counter || 0) + 1),
        prompt_list = eval_case.prompt_list,
        app_url = window.location.href.replace(window.location.hash, "").replace(/[^\/]*$/, ""),
        check_list,
        task_element,
        task_id,
        agent,
        start_time,
        case_result,
        case_error,
        job_version_id,
        web_script_id_list;

      function resolve(text) {
        return text.replace(/\{\{app_url\}\}/g, app_url);
      }

      function postPrompt(index) {
        var attachment = index === 0 ? eval_case.attachment : null,
          blob = attachment ? getAttachmentBlob(attachment) : null,
          post = {
            date: new Date().toISOString(),
            text: resolve(prompt_list[index]),
            response: false,
            author_title: "",
            attachment_name: attachment ? attachment.file_name : ""
          };
        return gadget.jio_post({
          portal_type: "Artificial Task Line",
          parent_relative_url: task_id,
          text_content: post.text,
          int_index: 2 * index,
          response: false,
          author_title: "",
          attachment_name: post.attachment_name,
          date: post.date
        })
          .push(function (task_line_id) {
            if (blob) {
              return gadget.jio_putAttachment(task_line_id, "file", blob)
                .push(function () {
                  return jIO.util.readBlobAsDataURL(blob);
                })
                .push(function (evt) {
                  post.attachment_link = evt.target.result;
                });
            }
          })
          .push(function () {
            return agent.appendPost(post);
          });
      }

      function clean() {
        gadget.current_version_id = undefined;
        if (task_element && task_element.parentNode) {
          task_element.parentNode.removeChild(task_element);
        }
        return new RSVP.Queue()
          .push(function () {
            return gadget.dropGadget(scope);
          })
          .push(undefined, function () {
            return;
          })
          .push(function () {
            if (web_script_id_list) {
              return gadget.cleanDefinedToolList([], web_script_id_list);
            }
          });
      }

      gadget.current_version_id = version_id;
      check_list =JSON.parse(resolve(JSON.stringify(eval_case.check_list)));
      return gadget.getSettingList(["harness_version_id"])
        .push(function (setting_list) {
          job_version_id = version_id !== undefined ? version_id : setting_list[0] || "";
          return gadget.cleanDefinedToolList(check_list.filter(function (check) {
            return check.type === "defined_tool";
          }).map(function (check) {
            return check.name;
          }), undefined, job_version_id);
        })
        .push(function () {
          return gadget.jio_allDocs({
            query: new SimpleQuery({key: "portal_type", type: "simple", value: "Web Script"}),
            select_list: []
          });
        })
        .push(function (result) {
          web_script_id_list = result.data.rows.map(function (row) {
            return row.id;
          });
          return gadget.jio_post({
            portal_type: "Artificial Task",
            parent_relative_url: "artificial_task_module",
            // Not "started": the task view does not start the processing,
            // the evaluator runs it with runTask.
            state: "stopped",
            modification_date: date,
            creation_date: date,
            title: "[eval] " + eval_case.id + " #" + (repeat_index + 1) + (version_id !== undefined ? " " + (version_id || "default") : "")
          });
        })
        .push(function (id) {
          task_id = id;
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
              return task_view.render({jio_key: task_id, doc: doc})
                .push(function () {
                  return task_view.getAgent();
                });
            });
        })
        .push(function (result) {
          var turn_queue = new RSVP.Queue();
          agent = result;
          prompt_list.forEach(function (prompt, index) {
            turn_queue
              .push(function () {
                return postPrompt(index);
              })
              .push(function () {
                return agent.runTask();
              });
          });
          start_time = Date.now();
          // The first to end wins, the other is cancelled.
          return new RSVP.Queue(RSVP.any([
            turn_queue
              .push(function () {
                return "Completed";
              }),
            RSVP.delay(eval_case.timeout_ms || DEFAULT_TIMEOUT_MS)
          ]))
            .push(function (end_message) {
              if (end_message) {
                return end_message;
              }
              // Stores what the agent found so far.
              return agent.cancelProcessing("Cancelled: evaluation timeout")
                .push(function () {
                  return "Timeout";
                });
            });
        })
        .push(function (end_message) {
          var duration_ms = Date.now() - start_time;
          return gadget.getTaskOutput(task_id, check_list, job_version_id)
            .push(function (task_output) {
              var metrics = window.ChatTrace.analyzeTrace(task_output.trace),
                check_result_list,
                ok_count,
                result;
              // The agent ends its processing on an error too.
              if (end_message === "Completed" && metrics.error) {
                end_message = "Error";
              }
              result = {
                answer: task_output.answer,
                final_answer: task_output.final_answer,
                metrics: metrics,
                end_message: end_message,
                tool_call_list: window.ChatTrace.getToolCallList(task_output.trace),
                defined_tool_dict: task_output.defined_tool_dict,
                plan_step_list: task_output.plan_step_list
              };
              check_result_list = check_list.map(function (check) {
                return Object.assign({description: describeCheck(check)}, runCheck(check, result));
              });
              ok_count = check_result_list.filter(function (check_result) {
                return check_result.ok;
              }).length;
              return {
                case_id: eval_case.id,
                hidden_from_agent: Boolean(eval_case.hidden_from_agent),
                version_id: version_id,
                repeat_index: repeat_index,
                task_id: task_id,
                end_message: end_message,
                blocked: end_message === "Timeout" || BLOCKED_ERROR_PATTERN.test(metrics.error || ""),
                answer: task_output.answer,
                metrics: metrics,
                check_result_list: check_result_list,
                pass: end_message === "Completed" && ok_count === check_result_list.length,
                score: check_result_list.length ? ok_count / check_result_list.length : 0,
                duration_ms: duration_ms
              };
            });
        })
        .push(function (result) {
          case_result = result;
        }, function (error) {
          case_error = error;
        })
        .push(function () {
          return clean();
        })
        .push(function () {
          if (case_error) {
            throw case_error;
          }
          return case_result;
        });
    })

    .declareMethod("storeRun", function (run_id, run_doc, case_definition_dict, case_result_list, status) {
      var gadget = this,
        run_summary = summarizeRun(case_result_list),
        verdict = "";
      function summarizeVersion(version_id) {
        return {case_summary_dict: summarizeByCase(case_result_list.filter(function (case_result) {
          return case_result.version_id === version_id;
        }))};
      }
      if (run_doc.kind === "comparison" && status === "done") {
        verdict = compareCaseSummary(summarizeVersion(run_doc.candidate_version_id),
          summarizeVersion(run_doc.baseline_version_id)).verdict;
      }
      return gadget.jio_put(run_id, Object.assign({}, run_doc, {
        status: status,
        verdict: verdict,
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
            harness_version_id: run_doc.harness_version_id,
            kind: run_doc.kind,
            baseline_version_id: run_doc.baseline_version_id,
            candidate_version_id: run_doc.candidate_version_id,
            case_definition_dict: case_definition_dict,
            case_result_list: case_result_list
          })], {type: "application/json"}));
        });
    })

    // Runs the cases of case_id_list (all if empty), each repeat times, one
    // at a time, and stores the run, updated after each case.
    // Returns {run_id, status, case_result_list}.
    .declareMethod("runEvaluation", function (case_id_list, repeat, version_id_list) {
      var gadget = this,
        run_count,
        job_list = [],
        case_definition_dict = {},
        case_result_list = [],
        run_id,
        run_doc,
        status,
        run_error;

      repeat = Math.min(Math.max(parseInt(repeat, 10) || 1, 1), 10);
      version_id_list = version_id_list && version_id_list.length ? version_id_list : [undefined];
      run_count = repeat * version_id_list.length;
      gadget.stop_requested = false;

      function runJob(job) {
        return gadget.notifyEvaluationProgress({
          state: "running",
          case_id: job.eval_case.id,
          repeat_index: job.run_index,
          repeat: run_count
        })
          .push(function () {
            return gadget.runCase(job.eval_case, job.repeat_index, job.version_id);
          })
          .push(function (case_result) {
            case_result_list.push(case_result);
            return gadget.storeRun(run_id, run_doc, case_definition_dict, case_result_list, "running");
          })
          .push(function () {
            return gadget.notifyEvaluationProgress({
              state: "done",
              case_id: job.eval_case.id,
              repeat_index: job.run_index,
              repeat: run_count,
              case_summary: summarizeByCase(case_result_list)[job.eval_case.id]
            });
          });
      }

      return gadget.getCaseList()
        .push(function (case_list) {
          case_list.forEach(function (case_item) {
            var eval_case = case_item.eval_case,
              i;
            if (case_id_list && case_id_list.length && case_id_list.indexOf(eval_case.id) === -1) {
              return;
            }
            case_definition_dict[eval_case.id] = JSON.stringify(eval_case);
            for (i = 0; i < repeat; i += 1) {
              (i % 2 ? version_id_list.slice().reverse() : version_id_list)
                .forEach(function (version_id, j) {
                  job_list.push({eval_case: eval_case, repeat_index: i, run_index: i * version_id_list.length + j,
                    version_id: version_id});
                });
            }
          });
          if (!job_list.length) {
            throw new Error("No case to run");
          }
          return gadget.getSettingList(["model", "baseUrl", "endpoint", "thinking", "max_loop_count",
            "harness_version_id"]);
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
          if (version_id_list.length === 2) {
            run_doc.kind = "comparison";
            run_doc.baseline_version_id = version_id_list[0];
            run_doc.candidate_version_id = version_id_list[1];
          } else {
            run_doc.harness_version_id = version_id_list[0] !== undefined ? version_id_list[0] :
                setting_list[5] || "";
          }
          return gadget.jio_post(Object.assign({status: "running"}, run_doc));
        })
        .push(function (id) {
          var queue = new RSVP.Queue();
          run_id = id;
          job_list.forEach(function (job) {
            queue.push(function () {
              if (!gadget.stop_requested) {
                return runJob(job);
              }
            });
          });
          return queue;
        })
        .push(function () {
          status = gadget.stop_requested ? "stopped" : "done";
        }, function (error) {
          // Before the run is stored, there is nothing to update.
          if (!run_id) {
            throw error;
          }
          status = "failed";
          run_error = error;
        })
        .push(function () {
          return gadget.storeRun(run_id, run_doc, case_definition_dict, case_result_list, status);
        })
        .push(function () {
          if (run_error) {
            throw run_error;
          }
          return {run_id: run_id, status: status, case_result_list: case_result_list};
        });
    });
}(window, document, rJS, RSVP));
