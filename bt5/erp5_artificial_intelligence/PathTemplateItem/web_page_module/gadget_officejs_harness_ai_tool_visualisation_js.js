/*global window, document, rJS */
/*jslint nomen: true, indent: 2, maxerr: 3 */
// The visualisation tool: shows to the user, in the answer, in an iframe, the
// static HTML of the model, a chart from its ECharts option, or an
// interactive app (HTML whose scripts run).
//
// execute() only checks the arguments. The iframe is made by getResultDom(),
// which the tool manager calls after each call of this tool, and for the
// stored trace of an answer, and gives to the chat, which shows it in the
// answer.
//
// The isolation of the iframes is given by the Content-Security-Policy of
// the Web Section of their page, not by this tool:
//
// - HTML: "html_viewer" (sandbox allow-same-origin). The HTML is untrusted
//   (the model may follow a prompt injection), so no script of it runs: no
//   "allow-scripts", which also disables <meta http-equiv="refresh">, forms,
//   popups and the navigation of the page. A script could send data out in
//   ways no Content-Security-Policy blocks (eg. WebRTC). The page keeps the
//   origin of the application, which puts the HTML in its document and
//   measures it to set the height of the iframe. Its policy allows no request
//   (no external, or same origin, which would send the cookies, image,
//   stylesheet, font or frame). The HTML is parsed by DOMParser and its nodes
//   adopted by the document of the page, which keeps its policy.
// - Chart: "chart_viewer" (sandbox allow-scripts): an isolated origin without
//   network where only the scripts of this site run. The ECharts library
//   renders the option of the model, which is only data (JSON, no function).
//   If ECharts shows a string of the option as HTML (eg. in a tooltip), no
//   inline script or event handler of it runs. The option is sent to the
//   viewer on its first load only, and nothing comes back: the height of the
//   iframe is the one asked.
// - App: "interactive_viewer" (sandbox allow-scripts): an isolated (opaque)
//   origin, so no access to the storage, cookies, DOM or scripts of the
//   application. The scripts of the HTML run and may load libraries from the
//   allowed CDNs (eg. Perspective, with WebAssembly and workers). The HTML is
//   sent by postMessage and written in the viewer document. The origin being
//   opaque, no application secret is reachable; but a script here can still
//   reach those CDNs and WebRTC, so this is for building the tools the user
//   asked for, not for showing untrusted content. The height is the one asked.
//
// A link clicked by the user is refused by the frame-src of the application
// page.
(function (window, document, rJS) {
  "use strict";

  var MAX_HTML_LENGTH = 1000000,
    MIN_HEIGHT = 40,
    MAX_HEIGHT = 3000,
    DEFAULT_CHART_HEIGHT = 400,
    DEFAULT_APP_HEIGHT = 600,
    HTML_VIEWER_PATH = "../html_viewer/gadget_officejs_harness_ai_html_viewer.html",
    CHART_VIEWER_PATH = "../chart_viewer/gadget_officejs_harness_ai_chart_viewer.html",
    INTERACTIVE_VIEWER_PATH = "../interactive_viewer/gadget_officejs_harness_ai_interactive_viewer.html";

  function getHeight(args, default_height) {
    return Math.min(Math.max(Math.round(Number(args.height) || default_height), MIN_HEIGHT), MAX_HEIGHT);
  }

  // The height of the content of the iframe, not of the iframe: the
  // scrollHeight of the document is at least the one of the iframe, which
  // could then never get smaller. Plus the height of the horizontal scroll
  // bar, if the content is wider than the iframe.
  function getContentHeight(frame) {
    var frame_document = frame.contentDocument,
      element = frame_document.documentElement;
    return Math.max(Math.ceil(element.getBoundingClientRect().height),
                    frame_document.body ? frame_document.body.scrollHeight : 0) +
      Math.max(frame.contentWindow.innerHeight - element.clientHeight, 0);
  }

  rJS(window)
    .declareAcquiredMethod("runSandboxJob", "runSandboxJob")
    .declareMethod('getDefinition', function () {
      return {
        name: "visualisation",
        description: "Show something visual to the user, rendered in this chat, under your answer: a " +
          "chart, a drawing, a diagram, a table, an interactive tool... Use it whenever the user asks " +
          "to see, draw, plot, display or build something, instead of telling them to save the code in " +
          "a file. Give exactly one of chart, html or app. For a chart (bar, line, pie, scatter, " +
          "heatmap, radar, gauge, tree, sankey...), give chart, an Apache ECharts 6 option: interactive " +
          "(tooltips, legend, zoom with dataZoom) and rendered for you; no toolbox saveAsImage " +
          "(downloads are blocked). For a static drawing, diagram or table, give html: static HTML and " +
          "SVG, where no JavaScript runs (<script> and event handlers are ignored); CSS and SVG " +
          "animations and :hover work; nothing external loads, use inline <style> and data: URIs for " +
          "images. For an interactive tool the user can click (a data grid, a pivot table, a live " +
          "filter, a small UI, a visualisation library), give app: HTML whose JavaScript runs, which " +
          "may load libraries from cdn.jsdelivr.net, cdnjs.cloudflare.com or unpkg.com (eg. Perspective " +
          "for data grids). It runs isolated, with no access to this chat and no network except those " +
          "CDNs. The user sees the rendered result, so do not repeat its source in your answer unless " +
          "asked.",
        parameters: {
          type: "object",
          properties: {
            chart: { type: "object", description: "An Apache ECharts 6 option object (title, tooltip, " +
              "legend, xAxis, yAxis, series, dataset, visualMap...), as JSON: each component is an object or an " +
              "array of objects (eg. \"title\": {\"text\": \"Sales\"}), no function (formatters " +
              "are template strings, eg. \"{b}: {c}\"), no URL. A sankey or graph series needs data, " +
              "its nodes ([{\"name\": ...}]), and links between their names." },
            html: { type: "string", description: "The static HTML to show: a whole document, or only " +
              "the content of its body (eg. an <svg> element). No JavaScript runs. It takes the height " +
              "of its content." },
            app: { type: "string", description: "Interactive HTML: a whole document whose <script> runs. " +
              "It runs in an isolated frame with no access to this chat; put the data it needs inside the " +
              "HTML (fetch to other sites is blocked). Give height, the frame does not resize itself.\n" +
              "The frame is sandboxed with an opaque origin: localStorage, sessionStorage, indexedDB and " +
              "document.cookie throw a SecurityError, keep the state in JavaScript variables; alert, " +
              "confirm and prompt do nothing, show messages in the page; a form is not submitted, handle " +
              "its submit event with preventDefault; no popup, new window or download.\n" +
              "Libraries load from cdn.jsdelivr.net, cdnjs.cloudflare.com or unpkg.com only. Prefer " +
              "jsDelivr with the exact npm path and a pinned version, which does not 404 or redirect: " +
              "\"https://cdn.jsdelivr.net/npm/<package>@<version>/<path/to/file>\" (eg. " +
              "\"https://cdn.jsdelivr.net/npm/echarts@5.5.1/dist/echarts.min.js\"). Do not guess a " +
              "cdnjs path, its layout differs per library. An ES module library (it uses `export`, or " +
              "its docs use `import`) must be loaded with <script type=\"module\"> and `import`, not a " +
              "plain <script src>, or its global is undefined. A library that spawns a web worker from " +
              "the CDN (eg. Perspective) may fail on a cross-origin redirect; use its prebuilt CDN " +
              "bundle if it has one. Errors (a failed load, a script or promise error, a blocked " +
              "request) are shown to the user in the frame." },
            height: { type: "integer", description: "The height in pixels of the chart (default " +
              DEFAULT_CHART_HEIGHT + ") or the app (default " + DEFAULT_APP_HEIGHT + "). Not for html." },
            title: { type: "string", description: "Short title shown above it." }
          }
        }
      };
    })
    // Called by the tool manager for all its tools: nothing to set.
    .declareMethod('render', function () {
      return;
    })
    .declareMethod('getConfirmation', function (args) {
      var script_src_list;
      if (typeof args.app !== "string") {
        return null;
      }
      script_src_list = (args.app.match(/<script\b[^>]*\bsrc\s*=\s*["']?[^"'\s>]+/gi) || [])
        .map(function (match) {
          return match.replace(/^[\s\S]*\bsrc\s*=\s*["']?/i, "");
        });
      return {
        key: "visualisation app",
        title: "The agent wants to run an interactive app it wrote" +
          (args.title ? " (\"" + args.title + "\")" : ""),
        detail: args.app.length + " characters of HTML and JavaScript." +
          (script_src_list.length ? "\nLibraries: " + script_src_list.join(", ") : ""),
        allow_task_label: "Allow apps for this task"
      };
    })
    .declareMethod('execute', function (args) {
      var mode_list = ["chart", "html", "app"].filter(function (key) {
          return args[key] !== undefined;
        }),
        mode = mode_list[0],
        result,
        length;
      if (mode_list.length !== 1) {
        return "Error: give exactly one of chart, html or app, nothing was displayed.";
      }
      if (mode === "chart" &&
          (typeof args.chart !== "object" || args.chart === null || Array.isArray(args.chart))) {
        return "Error: the chart must be an ECharts option object, nothing was displayed.";
      }
      if (mode !== "chart" && (typeof args[mode] !== "string" || !args[mode].trim())) {
        return "Error: the " + mode + " is empty, nothing was displayed.";
      }
      length = mode === "chart" ? JSON.stringify(args.chart).length : args[mode].length;
      if (length > MAX_HTML_LENGTH) {
        return "Error: the " + mode + " has " + length + " characters, more than the " +
          MAX_HTML_LENGTH + " allowed: nothing was displayed. Make it smaller.";
      }
      result = {
        content: "Displayed" + (args.title ? " \"" + args.title + "\"" : "") + " to the user (" +
          (mode === "chart" ? "a chart, " + length + " characters of option" :
              mode === "app" ? "an interactive app, " + length + " characters of HTML" :
              length + " characters of HTML") +
          "). Do not paste its source in your answer unless asked.",
        displayed: true
      };
      if (mode !== "chart") {
        return result;
      }
      // ECharts renders the option once in the sandbox: an error shown in
      // the iframe of the chart would not be seen by the model.
      return this.runSandboxJob("chart_check", {
        option: args.chart,
        height: getHeight(args, DEFAULT_CHART_HEIGHT)
      })
        .push(function (check) {
          if (!check.ok) {
            return "Error: ECharts can not render this chart (" + check.error + "), nothing was " +
              "displayed. Fix the option and call again.";
          }
          return result;
        });
    })
    // The element shown in the answer for a call of this tool, with its
    // arguments and the content of its result, or null. An app is run and
    // stopped with its button: without auto_run, it runs only once the user
    // clicks it.
    .declareMethod('getResultDom', function (args, content, displayed, auto_run) {
      var gadget = this,
        is_chart = typeof args.chart === "object" && args.chart !== null,
        is_app = typeof args.app === "string",
        is_html = typeof args.html === "string",
        container,
        title_element,
        frame,
        app_button,
        toggleApp,
        resize_observer;
      if (displayed !== true || (!is_chart && !is_app && !is_html)) {
        return null;
      }
      container = document.createElement("div");
      container.className = "post-visualisation";
      if (args.title) {
        title_element = document.createElement("div");
        title_element.className = "post-visualisation-title";
        title_element.textContent = args.title;
        container.appendChild(title_element);
      }
      frame = document.createElement("iframe");
      frame.className = "post-visualisation-frame";
      frame.title = args.title || (is_app ? "App" : is_html ? "HTML" : "Chart");
      if (is_app) {
        // Double check: the Content-Security-Policy of the interactive_viewer
        // Web Section already sandboxes its page with allow-scripts (opaque
        // origin), so the app has no access to the application.
        frame.setAttribute("sandbox", "allow-scripts");
        frame.style.height = getHeight(args, DEFAULT_APP_HEIGHT) + "px";
        app_button = document.createElement("button");
        app_button.type = "button";
        app_button.className = "post-visualisation-app-button";
        app_button.textContent = "Run app";
        container.appendChild(app_button);
        toggleApp = function () {
          if (frame.parentNode) {
            container.removeChild(frame);
            app_button.textContent = "Run app";
            return;
          }
          frame.addEventListener("load", function () {
            frame.contentWindow.postMessage({type: "harness_ai_interactive", html: args.app}, "*");
          }, {once: true});
          frame.src = new window.URL(INTERACTIVE_VIEWER_PATH, gadget.__path).href;
          container.appendChild(frame);
          app_button.textContent = "Stop app";
        };
        app_button.addEventListener("click", toggleApp);
        if (auto_run) {
          toggleApp();
        }
        return container;
      }
      container.appendChild(frame);
      frame.setAttribute("loading", "lazy");
      if (is_chart) {
        // Double check: the Content-Security-Policy of the chart_viewer Web
        // Section already sandboxes its page with allow-scripts.
        frame.setAttribute("sandbox", "allow-scripts");
        frame.style.height = getHeight(args, DEFAULT_CHART_HEIGHT) + "px";
        frame.addEventListener("load", function () {
          frame.contentWindow.postMessage({type: "harness_ai_chart", option: args.chart}, "*");
        }, {once: true});
        frame.src = new window.URL(CHART_VIEWER_PATH, gadget.__path).href;
        return container;
      }
      // On each load of the viewer page (also if the iframe loads again, eg.
      // moved in the page), puts the HTML in it, and follows the height of
      // its content.
      frame.addEventListener("load", function () {
        var frame_document = frame.contentDocument,
          html_document,
          last_height = -1;
        function resize() {
          var height = Math.min(Math.max(getContentHeight(frame), MIN_HEIGHT), MAX_HEIGHT);
          if (height !== last_height) {
            last_height = height;
            frame.style.height = height + "px";
          }
        }
        // Only in the viewer page: not in a page of the site to which a link
        // of the HTML, clicked by the user, led the iframe, which is not
        // under the policy of the viewer.
        if (!frame_document || frame_document.URL !== frame.src) {
          return;
        }
        html_document = new window.DOMParser().parseFromString(args.html, "text/html");
        // No link (<a>, also in SVG, and <area> of an image map): a click
        // would send a request with the cookies of the application. Its
        // content is kept.
        [].slice.call(html_document.querySelectorAll("a, area")).forEach(function (link) {
          while (link.firstChild) {
            link.parentNode.insertBefore(link.firstChild, link);
          }
          link.parentNode.removeChild(link);
        });
        // The page has a doctype: the content is measured in standards mode.
        frame_document.replaceChild(
          frame_document.adoptNode(html_document.documentElement),
          frame_document.documentElement
        );
        // No vertical scroll bar: the iframe takes the height of the content.
        // With !important, so that the CSS of the HTML does not override it.
        frame_document.documentElement.style.setProperty("overflow-y", "hidden", "important");
        if (resize_observer) {
          resize_observer.disconnect();
        }
        resize_observer = new window.ResizeObserver(resize);
        resize_observer.observe(frame_document.documentElement);
        if (frame_document.body) {
          resize_observer.observe(frame_document.body);
        }
        resize();
      });
      // Double check: the Content-Security-Policy of the html_viewer Web
      // Section already sandboxes its page with allow-same-origin.
      frame.setAttribute("sandbox", "allow-same-origin");
      frame.src = new window.URL(HTML_VIEWER_PATH, gadget.__path).href;
      return container;
    });
}(window, document, rJS));
