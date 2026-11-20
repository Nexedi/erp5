/*global window, document, rJS */
/*jslint nomen: true, indent: 2, maxerr: 3 */
// The visualisation tool: shows to the user, in the answer, in an iframe,
// the static HTML of the model, or a chart from its ECharts option.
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
//   origin of the application, which writes the HTML in its document and
//   measures it to set the height of the iframe. Its policy allows no request
//   (no external, or same origin, which would send the cookies, image,
//   stylesheet, font or frame), and the document keeps it when the HTML is
//   written in it.
// - Chart: "chart_viewer" (sandbox allow-scripts): an isolated origin without
//   network where only the scripts of this site run. The ECharts library
//   renders the option of the model, which is only data (JSON, no function).
//   If ECharts shows a string of the option as HTML (eg. in a tooltip), no
//   inline script or event handler of it runs. The option is sent to the
//   viewer on its first load only, and nothing comes back: the height of the
//   iframe is the one asked.
//
// Both serve the same page. A link clicked by the user is refused by the
// frame-src of the application page.
(function (window, document, rJS) {
  "use strict";

  var DISPLAYED_PREFIX = "Displayed",
    MAX_HTML_LENGTH = 1000000,
    MIN_HEIGHT = 40,
    MAX_HEIGHT = 3000,
    DEFAULT_CHART_HEIGHT = 400,
    HTML_VIEWER_PATH = "../html_viewer/gadget_officejs_harness_ai_visualisation_viewer.html",
    CHART_VIEWER_PATH = "../chart_viewer/gadget_officejs_harness_ai_visualisation_viewer.html";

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
    .declareMethod('getDefinition', function () {
      return {
        name: "visualisation",
        description: "Show something visual to the user, rendered in this chat, under your answer: a " +
          "chart, a drawing, a diagram, a table... Use it whenever the user asks to see, draw, plot or " +
          "display something, instead of telling them to save the code in a file. Give either chart " +
          "or html. For a chart (bar, line, pie, scatter, heatmap, radar, gauge, tree, sankey...), give " +
          "chart, an Apache ECharts 4 option: interactive (tooltips, legend, zoom with dataZoom) and " +
          "rendered for you; no toolbox saveAsImage (downloads are blocked). For anything else, " +
          "give html: static HTML and SVG, where no JavaScript runs (<script> and event handlers " +
          "are ignored); CSS and SVG animations, and CSS :hover, work. Nothing external loads in " +
          "either: no image, stylesheet, font or library from a URL; use inline <style> and data: " +
          "URIs for images. The user sees the rendered result, so do not repeat its source in your " +
          "answer unless asked.",
        parameters: {
          type: "object",
          properties: {
            chart: { type: "object", description: "An Apache ECharts 4 option object (title, tooltip, " +
              "legend, xAxis, yAxis, series, dataset, visualMap...), as JSON: no function (formatters " +
              "are template strings, eg. \"{b}: {c}\"), no URL." },
            html: { type: "string", description: "The static HTML to show: a whole document, or only " +
              "the content of its body (eg. an <svg> element). It takes the height of its content." },
            height: { type: "integer", description: "The height of the chart in pixels (default " +
              DEFAULT_CHART_HEIGHT + "). Not for html." },
            title: { type: "string", description: "Short title shown above it." }
          }
        }
      };
    })
    // Called by the tool manager for all its tools: nothing to set.
    .declareMethod('render', function () {
      return;
    })
    .declareMethod('execute', function (args) {
      var is_chart = args.chart !== undefined,
        length;
      if (is_chart === (args.html !== undefined)) {
        return "Error: give either chart or html, nothing was displayed.";
      }
      if (is_chart && (typeof args.chart !== "object" || args.chart === null || Array.isArray(args.chart))) {
        return "Error: the chart must be an ECharts option object, nothing was displayed.";
      }
      if (!is_chart && (typeof args.html !== "string" || !args.html.trim())) {
        return "Error: the html is empty, nothing was displayed.";
      }
      length = is_chart ? JSON.stringify(args.chart).length : args.html.length;
      if (length > MAX_HTML_LENGTH) {
        return "Error: the " + (is_chart ? "chart" : "html") + " has " + length + " characters, more " +
          "than the " + MAX_HTML_LENGTH + " allowed: nothing was displayed. Make it smaller.";
      }
      return DISPLAYED_PREFIX + (args.title ? " \"" + args.title + "\"" : "") + " to the user (" +
        (is_chart ? "a chart, " + length + " characters of option" : length + " characters of HTML") +
        "). Do not paste its source in your answer unless asked.";
    })
    // The element shown in the answer for a call of this tool, with its
    // arguments and the content of its result, or null.
    .declareMethod('getResultDom', function (args, content) {
      var gadget = this,
        container,
        title_element,
        frame,
        is_written = false,
        resize_observer;
      if (typeof content !== "string" || content.indexOf(DISPLAYED_PREFIX) !== 0 ||
          (typeof args.html !== "string" && (typeof args.chart !== "object" || args.chart === null))) {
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
      frame.title = args.title || (typeof args.html === "string" ? "HTML" : "Chart");
      container.appendChild(frame);
      if (typeof args.html !== "string") {
        frame.style.height = Math.min(Math.max(Math.round(Number(args.height) || DEFAULT_CHART_HEIGHT),
                                               MIN_HEIGHT), MAX_HEIGHT) + "px";
        frame.addEventListener("load", function () {
          frame.contentWindow.postMessage({type: "harness_ai_chart", option: args.chart}, "*");
        }, {once: true});
        frame.src = new window.URL(CHART_VIEWER_PATH, gadget.__path).href;
        return container;
      }
      // On the first load, of the viewer page, writes the HTML in it.
      // Then follows the height of the content (also after the next loads, eg.
      // the one which follows the writing).
      frame.addEventListener("load", function () {
        var frame_document = frame.contentDocument,
          last_height = -1;
        function resize() {
          var height = Math.min(Math.max(getContentHeight(frame), MIN_HEIGHT), MAX_HEIGHT);
          if (height !== last_height) {
            last_height = height;
            frame.style.height = height + "px";
          }
        }
        if (!frame_document) {
          return;
        }
        if (!is_written) {
          is_written = true;
          frame_document.open();
          // Without a doctype, the page would be in quirks mode, where the
          // body takes the height of the iframe: its content could not be
          // measured.
          frame_document.write((/^\s*<!doctype/i.test(args.html) ? "" : "<!DOCTYPE html>") + args.html);
          frame_document.close();
        }
        if (!frame_document.documentElement) {
          return;
        }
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
      frame.src = new window.URL(HTML_VIEWER_PATH, gadget.__path).href;
      return container;
    });
}(window, document, rJS));
