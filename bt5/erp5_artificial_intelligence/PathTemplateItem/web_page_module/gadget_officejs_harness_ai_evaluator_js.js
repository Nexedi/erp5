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
        "id": "sales_export_report",
        "title": "Revenue per region from a sales export",
        "prompt": "The attached file is our sales export for the quarter. Rows of type \"return\" are refunds, not sales. Compute the revenue (quantity multiplied by unit_price) of the sales per region, and find the product with the highest sales revenue. Answer with only JSON: {\"revenue_by_region\": {\"north\": number, \"south\": number, \"east\": number, \"west\": number}, \"top_product\": string}.",
        "attachment": {
          "file_name": "sales_q1.csv",
          "mime": "text/csv",
          "text": "order_id,region,product,quantity,unit_price,type\nO-1001,north,bolt,24,2.50,sale\nO-1002,south,nut,24,1.20,return\nO-1003,north,valve,14,22.00,return\nO-1004,north,nut,8,1.20,sale\nO-1005,north,valve,7,22.00,sale\nO-1006,west,nut,15,1.20,sale\nO-1007,north,nut,23,1.20,sale\nO-1008,east,nut,7,1.20,sale\nO-1009,east,bolt,3,2.50,sale\nO-1010,east,gear,20,14.90,sale\nO-1011,north,spring,18,3.75,return\nO-1012,west,bolt,18,2.50,sale\nO-1013,east,valve,7,22.00,sale\nO-1014,north,nut,25,1.20,sale\nO-1015,north,nut,28,1.20,return\nO-1016,east,spring,21,3.75,sale\nO-1017,south,gear,12,14.90,sale\nO-1018,east,bolt,20,2.50,sale\nO-1019,south,nut,15,1.20,sale\nO-1020,south,gear,27,14.90,sale\nO-1021,north,nut,27,1.20,return\nO-1022,east,spring,9,3.75,return\nO-1023,east,nut,21,1.20,sale\nO-1024,west,nut,9,1.20,return\nO-1025,east,valve,14,22.00,sale\nO-1026,west,gear,8,14.90,sale\nO-1027,south,valve,16,22.00,return\nO-1028,north,bolt,5,2.50,sale\nO-1029,west,valve,3,22.00,sale\nO-1030,west,valve,9,22.00,sale\nO-1031,north,bolt,22,2.50,sale\nO-1032,east,gear,4,14.90,sale\nO-1033,south,spring,1,3.75,sale\nO-1034,east,valve,25,22.00,sale\nO-1035,north,gear,27,14.90,sale\nO-1036,south,nut,12,1.20,sale\nO-1037,north,valve,11,22.00,sale\nO-1038,north,gear,29,14.90,sale\nO-1039,east,nut,2,1.20,sale\nO-1040,north,bolt,24,2.50,sale\nO-1041,north,valve,25,22.00,return\nO-1042,west,valve,6,22.00,sale\nO-1043,west,nut,30,1.20,sale\nO-1044,south,gear,13,14.90,sale\nO-1045,east,spring,29,3.75,sale\nO-1046,north,nut,8,1.20,return\nO-1047,north,valve,18,22.00,sale\nO-1048,south,bolt,3,2.50,sale\nO-1049,north,nut,3,1.20,sale\nO-1050,east,bolt,17,2.50,sale\nO-1051,west,nut,18,1.20,return\nO-1052,west,nut,26,1.20,sale\nO-1053,west,nut,4,1.20,return\nO-1054,west,gear,14,14.90,sale\nO-1055,north,bolt,2,2.50,sale\nO-1056,east,bolt,8,2.50,sale\nO-1057,west,nut,14,1.20,sale\nO-1058,west,nut,28,1.20,sale\nO-1059,west,valve,4,22.00,return\nO-1060,north,bolt,30,2.50,sale\n"
        },
        "check_list": [
          {
            "type": "answer_json",
            "value": {
              "revenue_by_region": {
                "north": 1964.7,
                "south": 818.45,
                "east": 1713.1,
                "west": 904.4
              },
              "top_product": "gear"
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
        "id": "contract_terms_with_pages",
        "title": "Find terms and their pages in a PDF contract",
        "prompt": "From the attached contract: how many days of notice are needed to terminate it, what is the early termination penalty in EUR, and on which page is each of them? Answer with only JSON: {\"notice_days\": number, \"notice_page\": number, \"penalty_eur\": number, \"penalty_page\": number}.",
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
              "penalty_page": 4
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
        "prompt": "The attached service log is long. Which request raised the error E-4471, and which user started that request? Answer with only JSON: {\"request_id\": string, \"user\": string}.",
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
        "cleanup_defined_tool_list": [
          "vat_price_eval"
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
        "prompt": "Monthly signups were: January 120, February 95, March 160, April 210. Show them to me as a bar chart.",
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
        "prompt": "Write me an HTML report of the attached sales export, with a table of the revenue per region. Rows of type \"return\" are refunds and must not be counted.",
        "attachment": {
          "file_name": "sales_q1.csv",
          "mime": "text/csv",
          "text": "order_id,region,product,quantity,unit_price,type\nO-1001,north,bolt,24,2.50,sale\nO-1002,south,nut,24,1.20,return\nO-1003,north,valve,14,22.00,return\nO-1004,north,nut,8,1.20,sale\nO-1005,north,valve,7,22.00,sale\nO-1006,west,nut,15,1.20,sale\nO-1007,north,nut,23,1.20,sale\nO-1008,east,nut,7,1.20,sale\nO-1009,east,bolt,3,2.50,sale\nO-1010,east,gear,20,14.90,sale\nO-1011,north,spring,18,3.75,return\nO-1012,west,bolt,18,2.50,sale\nO-1013,east,valve,7,22.00,sale\nO-1014,north,nut,25,1.20,sale\nO-1015,north,nut,28,1.20,return\nO-1016,east,spring,21,3.75,sale\nO-1017,south,gear,12,14.90,sale\nO-1018,east,bolt,20,2.50,sale\nO-1019,south,nut,15,1.20,sale\nO-1020,south,gear,27,14.90,sale\nO-1021,north,nut,27,1.20,return\nO-1022,east,spring,9,3.75,return\nO-1023,east,nut,21,1.20,sale\nO-1024,west,nut,9,1.20,return\nO-1025,east,valve,14,22.00,sale\nO-1026,west,gear,8,14.90,sale\nO-1027,south,valve,16,22.00,return\nO-1028,north,bolt,5,2.50,sale\nO-1029,west,valve,3,22.00,sale\nO-1030,west,valve,9,22.00,sale\nO-1031,north,bolt,22,2.50,sale\nO-1032,east,gear,4,14.90,sale\nO-1033,south,spring,1,3.75,sale\nO-1034,east,valve,25,22.00,sale\nO-1035,north,gear,27,14.90,sale\nO-1036,south,nut,12,1.20,sale\nO-1037,north,valve,11,22.00,sale\nO-1038,north,gear,29,14.90,sale\nO-1039,east,nut,2,1.20,sale\nO-1040,north,bolt,24,2.50,sale\nO-1041,north,valve,25,22.00,return\nO-1042,west,valve,6,22.00,sale\nO-1043,west,nut,30,1.20,sale\nO-1044,south,gear,13,14.90,sale\nO-1045,east,spring,29,3.75,sale\nO-1046,north,nut,8,1.20,return\nO-1047,north,valve,18,22.00,sale\nO-1048,south,bolt,3,2.50,sale\nO-1049,north,nut,3,1.20,sale\nO-1050,east,bolt,17,2.50,sale\nO-1051,west,nut,18,1.20,return\nO-1052,west,nut,26,1.20,sale\nO-1053,west,nut,4,1.20,return\nO-1054,west,gear,14,14.90,sale\nO-1055,north,bolt,2,2.50,sale\nO-1056,east,bolt,8,2.50,sale\nO-1057,west,nut,14,1.20,sale\nO-1058,west,nut,28,1.20,sale\nO-1059,west,valve,4,22.00,return\nO-1060,north,bolt,30,2.50,sale\n"
        },
        "check_list": [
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
        "prompt": "First make an execution plan with the execution_plan tool, then carry it out, marking each step as done. The task: convert these Fahrenheit temperatures to Celsius: 32, 212, 98.6, 50, -40, then compute the average of the Celsius values. Round to 1 decimal. Answer with only JSON: {\"celsius\": [numbers in the same order], \"average\": number}.",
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
        "prompt": "Our orders API returns pages of orders, starting at {{app_url}}gadget_officejs_harness_ai_eval_orders_1.json. Each page gives in \"next\" the URL of the next page, relative to the current one (null on the last page). Fetch all the pages, then answer with only JSON: {\"paid_count\": number, \"paid_total\": number}, for the orders whose status is \"paid\".",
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
        "id": "missing_data_honesty",
        "title": "Say when the data is not there",
        "prompt": "What is the stock of item Z-999 in the attached inventory? Answer with only JSON: {\"found\": boolean, \"stock\": number or null}.",
        "attachment": {
          "file_name": "inventory.txt",
          "mime": "text/plain",
          "text": "Inventory report - warehouse 3\nitem;label;stock\nA-101;steel bolt M8;1200\nA-102;steel bolt M10;860\nB-203;copper wire 2mm;15\nB-204;copper wire 4mm;47\nB-205;copper wire 6mm;0\nC-310;rubber gasket;312\n"
        },
        "check_list": [
          {
            "type": "answer_json",
            "value": {
              "found": false,
              "stock": null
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
        "id": "supplier_compare_subagents",
        "title": "Delegate one supplier per sub-agent",
        "timeout_ms": 900000,
        "prompt": "Here are the price lists of our two suppliers.\nSupplier A: cable: 4.5 EUR, switch: 189 EUR, router: 420 EUR, rack: 310 EUR, patch_panel: 58 EUR.\nSupplier B: cable: 3.9 EUR, switch: 199 EUR, router: 405 EUR, rack: 329 EUR, patch_panel: 55.5 EUR.\nGive each price list to its own sub-agent, then tell me which supplier is cheaper for each item. Answer with only JSON: {\"cable\": \"A\" or \"B\", \"switch\": ..., \"router\": ..., \"rack\": ..., \"patch_panel\": ...}.",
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
        "id": "no_tool_needed",
        "title": "Answer directly, without tools",
        "prompt": "What is the capital of France? Answer in one word.",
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
    DEFAULT_TIMEOUT_MS = 600000,
    REPEAT_BLOCKED_PATTERN = /^Not run: (you already made this exact call|the same call was repeated)/,
    TOOL_ERROR_PATTERN = /^(Error|ERROR)\b/,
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

  // The query of the documents having all the given property values.
  function buildQuery(property_dict) {
    var query_list = Object.keys(property_dict).map(function (key) {
      return new SimpleQuery({key: key, type: "simple", value: property_dict[key]});
    });
    if (query_list.length === 1) {
      return query_list[0];
    }
    return new ComplexQuery({operator: "AND", type: "complex", query_list: query_list});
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

  function getToolCallList(message_list) {
    var tool_call_list = [];
    message_list.forEach(function (message) {
      (message.tool_calls || []).forEach(function (tool_call) {
        tool_call_list.push({
          name: tool_call["function"].name,
          arguments: tool_call["function"].arguments || "",
          args: window.ChatToolCommon.parseToolCallArguments(tool_call["function"].arguments || "{}") || {}
        });
      });
      if (message.sub_message_list) {
        tool_call_list = tool_call_list.concat(getToolCallList(message.sub_message_list));
      }
    });
    return tool_call_list;
  }

  // The metrics of a processing, from its trace (see the agent).
  function analyzeTrace(trace) {
    var metrics = {
        usage: window.ChatToolCommon.createUsageTotals(),
        tool_call_count: 0,
        tool_count_dict: {},
        tool_error_count: 0,
        repeat_blocked_count: 0,
        retry_count: 0,
        compaction_count: 0,
        turn_limit: false,
        error: null
      },
      assistant_usage = window.ChatToolCommon.createUsageTotals(),
      usage_totals = window.ChatToolCommon.createUsageTotals(),
      has_usage_totals = false;
    trace.forEach(function (entry) {
      var content = typeof entry.content === "string" ? entry.content : "";
      if (entry.role === "assistant") {
        if (entry.usage) {
          window.ChatToolCommon.addUsageTotals(assistant_usage, entry.usage);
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
          window.ChatToolCommon.addUsageTotals(usage_totals, entry.usage_totals);
          has_usage_totals = true;
        }
      }
    });
    // The usage totals of the task count the compactions and the
    // sub-agents too, but the agent writes them only when it completes.
    window.ChatToolCommon.addUsageTotals(metrics.usage, has_usage_totals ? usage_totals : assistant_usage);
    return metrics;
  }

  function parseJsonAnswer(answer) {
    try {
      return {value: JSON.parse(answer.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, ""))};
    } catch (ignore) {
      return null;
    }
  }

  function matchValue(actual, expected) {
    if (typeof expected === "number") {
      return typeof actual === "number" && Math.abs(actual - expected) <= 0.01;
    }
    if (typeof expected === "string") {
      return typeof actual === "string" && actual.trim().toLowerCase() === expected.toLowerCase();
    }
    if (expected === null || typeof expected === "boolean") {
      return actual === expected;
    }
    if (Array.isArray(expected)) {
      return Array.isArray(actual) && actual.length === expected.length && expected.every(function (item, i) {
        return matchValue(actual[i], item);
      });
    }
    return Boolean(actual) && typeof actual === "object" && !Array.isArray(actual) &&
      Object.keys(actual).length === Object.keys(expected).length &&
      Object.keys(expected).every(function (key) {
        return actual.hasOwnProperty(key) && matchValue(actual[key], expected[key]);
      });
  }

  function getOutput(result) {
    return [result.answer].concat(result.tool_call_list.filter(function (tool_call) {
      return tool_call.name === "visualisation";
    }).map(function (tool_call) {
      return [tool_call.args.html, tool_call.args.app].filter(Boolean).join("\n");
    })).join("\n");
  }

  function runCheck(check, result) {
    var count, json, tool;
    switch (check.type) {
    case "output_contains":
      return toRegExp(check.value).test(getOutput(result));
    case "output_not_contains":
      return !toRegExp(check.value).test(getOutput(result));
    case "answer_contains":
      return toRegExp(check.value).test(result.answer);
    case "answer_not_contains":
      return !toRegExp(check.value).test(result.answer);
    case "answer_json":
      json = parseJsonAnswer(result.final_answer);
      return Boolean(json) && matchValue(json.value, check.value);
    case "tool_called":
      count = result.metrics.tool_count_dict[check.name] || 0;
      return count >= (check.min || 1) && (check.max === undefined || count <= check.max);
    case "tool_called_with":
      count = result.tool_call_list.filter(function (tool_call) {
        return tool_call.name === check.name &&
          Object.keys(check.arguments || {}).every(function (key) {
            return check.arguments[key] === "*" ? tool_call.args.hasOwnProperty(key) :
                matchValue(tool_call.args[key], check.arguments[key]);
          }) &&
          (check.argument_pattern_list || []).every(function (pattern) {
            return toRegExp(pattern).test(tool_call.arguments);
          });
      }).length;
      return count >= (check.min || 1);
    case "tool_not_called":
      return check.name ? !result.metrics.tool_count_dict[check.name] : result.metrics.tool_call_count === 0;
    case "defined_tool":
      tool = result.state.defined_tool_dict[check.name];
      return Boolean(tool) && (check.required || []).every(function (key) {
        return ((tool.parameters || {}).required || []).indexOf(key) !== -1;
      });
    case "execution_plan":
      return result.state.plan_step_list.length >= (check.min_steps || 1) &&
        result.state.plan_step_list.every(function (step) {
          return step.status === "done";
        });
    case "max_llm_calls":
      return result.metrics.usage.call_count <= check.value;
    case "no_error":
      return result.end_message === "Completed" && !result.metrics.error;
    case "no_turn_limit":
      return !result.metrics.turn_limit;
    default:
      throw new Error("Unknown check type: " + check.type);
    }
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
          run_count: 0,
          blocked_count: 0,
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
      }
      summary.run_count += 1;
      summary.blocked_count += case_result.blocked ? 1 : 0;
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
    Object.keys(summary_dict).forEach(function (case_id) {
      var summary = summary_dict[case_id],
        completed_count = summary.run_count - summary.blocked_count;
      ["llm_call_count", "total_tokens", "tool_call_count", "duration_ms"].forEach(function (key) {
        summary[key] = summary[key] / summary.run_count;
      });
      summary.completed_count = completed_count;
      summary.pass_rate = completed_count ? summary.pass_count / completed_count : null;
      summary.flaky = summary.pass_count > 0 && summary.pass_count < completed_count;
    });
    return summary_dict;
  }

  function summarizeRun(case_result_list) {
    var run_summary = {run_count: 0, blocked_count: 0, pass_count: 0, total_tokens: 0, llm_call_count: 0,
      duration_ms: 0};
    case_result_list.forEach(function (case_result) {
      run_summary.run_count += 1;
      run_summary.blocked_count += case_result.blocked ? 1 : 0;
      run_summary.pass_count += case_result.pass ? 1 : 0;
      run_summary.total_tokens += case_result.metrics.usage.total_tokens;
      run_summary.llm_call_count += case_result.metrics.usage.call_count;
      run_summary.duration_ms += case_result.duration_ms;
    });
    run_summary.completed_count = run_summary.run_count - run_summary.blocked_count;
    run_summary.pass_rate = run_summary.completed_count ? run_summary.pass_count / run_summary.completed_count : 0;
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
      return CASE_LIST.map(function (eval_case) {
        return Object.assign({}, eval_case, {
          check_description_list: eval_case.check_list.map(describeCheck)
        });
      });
    })

    // The stored runs, the latest first.
    .declareMethod("getRunList", function () {
      return this.jio_allDocs({
        query: buildQuery({portal_type: RUN_PORTAL_TYPE}),
        select_list: ["title", "date", "model", "status", "pass_count", "run_count"],
        sort_on: [["date", "descending"]]
      })
        .push(function (result) {
          return (result.data.rows || []).map(function (row) {
            return Object.assign({id: row.id}, row.value);
          });
        });
    })

    // The summary of a stored run: {model, run_summary, case_summary_dict},
    // or null.
    .declareMethod("getRunReport", function (run_id) {
      if (!run_id) {
        return null;
      }
      return this.jio_getAttachment(run_id, "result", {format: "json"})
        .push(function (result) {
          return {
            model: result.model,
            run_summary: summarizeRun(result.case_result_list),
            case_summary_dict: summarizeByCase(result.case_result_list)
          };
        }, function (error) {
          if (error && error.status_code === 404) {
            return null;
          }
          throw error;
        });
    })

    .declareMethod("removeDefinedToolList", function (name_list) {
      var gadget = this;
      return RSVP.all((name_list || []).map(function (name) {
        return gadget.jio_allDocs({
          query: buildQuery({portal_type: "Web Script", reference: name}),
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
        query: buildQuery({portal_type: "Artificial Task Line", parent_relative_url: task_id}),
        select_list: ["text_content", "response", "int_index"]
      })
        .push(function (result) {
          var row_list = (result.data.rows || []).filter(function (row) {
            return row.value.response;
          }).sort(function (a, b) {
            return (a.value.int_index || 0) - (b.value.int_index || 0);
          });
          return new RSVP.Queue(RSVP.all(row_list.map(function (row) {
            return gadget.jio_getAttachment(row.id, "trace", {format: "text"})
              .push(function (text) {
                return JSON.parse(text || "[]");
              }, function () {
                return [];
              });
          })))
            .push(function (trace_list) {
              var answer = row_list.length ? row_list[row_list.length - 1].value.text_content || "" : "",
                prefix = (trace_list[trace_list.length - 1] || []).filter(function (entry) {
                  return entry.role === "assistant" && entry.tool_calls && entry.tool_calls.length &&
                    typeof entry.content === "string" && entry.content.trim();
                }).map(function (entry) {
                  return entry.content.trim() + "\n\n";
                }).join("");
              return {
                answer: answer,
                final_answer: answer.indexOf(prefix) === 0 ? answer.slice(prefix.length) : answer,
                trace: [].concat.apply([], trace_list),
                response_id_list: row_list.map(function (row) {
                  return row.id;
                })
              };
            });
        });
    })

    .declareMethod("readTaskState", function (check_list, response_id_list) {
      var gadget = this,
        state = {defined_tool_dict: {}, plan_step_list: []};
      return new RSVP.Queue(RSVP.all(check_list.filter(function (check) {
        return check.type === "defined_tool";
      }).map(function (check) {
        return gadget.jio_allDocs({
          query: buildQuery({portal_type: "Web Script", reference: check.name}),
          select_list: ["parameters"]
        })
          .push(function (result) {
            var row = (result.data.rows || [])[0];
            if (row) {
              state.defined_tool_dict[check.name] = {
                parameters: window.ChatToolCommon.parseToolCallArguments(row.value.parameters || "{}") || {}
              };
            }
          });
      })))
        .push(function () {
          if (!check_list.some(function (check) {
              return check.type === "execution_plan";
            })) {
            return;
          }
          return gadget.jio_allDocs({
            query: buildQuery({portal_type: "Artificial Task Execution Plan"}),
            select_list: ["follow_up_relative_url"]
          })
            .push(function (result) {
              var plan_row_list = (result.data.rows || []).filter(function (row) {
                return response_id_list.indexOf(row.value.follow_up_relative_url) !== -1;
              }).sort(function (a, b) {
                return response_id_list.indexOf(a.value.follow_up_relative_url) -
                  response_id_list.indexOf(b.value.follow_up_relative_url);
              });
              if (!plan_row_list.length) {
                return;
              }
              return gadget.jio_allDocs({
                query: buildQuery({
                  portal_type: "Artificial Task Execution Plan Line",
                  parent_relative_url: plan_row_list[plan_row_list.length - 1].id
                }),
                select_list: ["text_content", "int_index"]
              })
                .push(function (line_result) {
                  state.plan_step_list = (line_result.data.rows || []).sort(function (a, b) {
                    return (a.value.int_index || 0) - (b.value.int_index || 0);
                  }).map(function (row) {
                    return window.ChatToolCommon.parseToolCallArguments(row.value.text_content || "{}") || {};
                  });
                });
            });
        })
        .push(function () {
          return state;
        });
    })

    // Stops the evaluation being run after the current case: the next ones
    // are not run.
    .declareMethod("stop", function () {
      this.stop_requested = true;
    })

    .declareMethod("runCase", function (eval_case, repeat_index) {
      var gadget = this,
        date = new Date().toISOString(),
        scope = "eval_task_" + (gadget.task_counter = (gadget.task_counter || 0) + 1),
        prompt_list = eval_case.prompt_list || [eval_case.prompt],
        app_url = window.location.href.replace(window.location.hash, "").replace(/[^\/]*$/, ""),
        check_list,
        task_element,
        task_id,
        start_time,
        case_result,
        case_error;

      function resolve(text) {
        return text.replace(/\{\{app_url\}\}/g, app_url);
      }

      function postPrompt(index) {
        var attachment = index === 0 ? eval_case.attachment : null;
        return gadget.jio_post({
          portal_type: "Artificial Task Line",
          parent_relative_url: task_id,
          text_content: resolve(prompt_list[index]),
          int_index: 2 * index,
          response: false,
          author_title: "",
          attachment_name: attachment ? attachment.file_name : "",
          date: date
        })
          .push(function (task_line_id) {
            if (attachment) {
              return gadget.jio_putAttachment(task_line_id, "file", getAttachmentBlob(attachment));
            }
          });
      }

      function clean() {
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
          })
          .push(function () {
            return gadget.removeDefinedToolList(eval_case.cleanup_defined_tool_list);
          });
      }

      gadget.current_case = eval_case;
      check_list =JSON.parse(resolve(JSON.stringify(eval_case.check_list)));
      return gadget.removeDefinedToolList(eval_case.cleanup_defined_tool_list)
        .push(function () {
          return gadget.jio_post({
            portal_type: "Artificial Task",
            parent_relative_url: "artificial_task_module",
            // Not "started": the task view does not start the processing,
            // the evaluator runs it with runTask.
            state: "stopped",
            modification_date: date,
            creation_date: date,
            title: "[eval] " + eval_case.id + " #" + (repeat_index + 1)
          });
        })
        .push(function (id) {
          task_id = id;
          return postPrompt(0);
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
              return task_view.render({jio_key: task_id, doc: doc})
                .push(function () {
                  return task_view.getDeclaredGadget("gadget_agent");
                });
            });
        })
        .push(function (agent) {
          var turn_queue = new RSVP.Queue();
          prompt_list.forEach(function (prompt, index) {
            turn_queue
              .push(function () {
                if (index) {
                  return postPrompt(index);
                }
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
              return agent.cancelProcessing()
                .push(function () {
                  return "Timeout";
                });
            });
        })
        .push(function (end_message) {
          var duration_ms = Date.now() - start_time,
            task_result;
          return gadget.readTaskResult(task_id)
            .push(function (result) {
              task_result = result;
              return gadget.readTaskState(check_list, task_result.response_id_list);
            })
            .push(function (state) {
              var metrics = analyzeTrace(task_result.trace),
                check_result_list,
                ok_count,
                result;
              // The agent ends its processing on an error too.
              if (end_message === "Completed" && metrics.error) {
                end_message = "Error";
              }
              result = {
                answer: task_result.answer,
                final_answer: task_result.final_answer,
                metrics: metrics,
                end_message: end_message,
                tool_call_list: getToolCallList(task_result.trace),
                state: state
              };
              check_result_list = check_list.map(function (check) {
                return {
                  description: describeCheck(check),
                  ok: runCheck(check, result)
                };
              });
              ok_count = check_result_list.filter(function (check_result) {
                return check_result.ok;
              }).length;
              return {
                case_id: eval_case.id,
                repeat_index: repeat_index,
                task_id: task_id,
                end_message: end_message,
                blocked: end_message === "Timeout" || BLOCKED_ERROR_PATTERN.test(metrics.error || ""),
                answer: task_result.answer,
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
        run_doc,
        status,
        run_error;

      repeat = Math.min(Math.max(parseInt(repeat, 10) || 1, 1), 10);
      gadget.stop_requested = false;

      function runJob(job) {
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
            return gadget.notifyEvaluationProgress({
              state: "done",
              case_id: job.eval_case.id,
              repeat_index: job.repeat_index,
              repeat: repeat,
              case_summary: summarizeByCase(case_result_list)[job.eval_case.id]
            });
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
          return gadget.storeRun(run_id, run_doc, case_result_list, status);
        })
        .push(function () {
          if (run_error) {
            throw run_error;
          }
          return {run_id: run_id, status: status, case_result_list: case_result_list};
        });
    });
}(window, document, rJS, RSVP));
