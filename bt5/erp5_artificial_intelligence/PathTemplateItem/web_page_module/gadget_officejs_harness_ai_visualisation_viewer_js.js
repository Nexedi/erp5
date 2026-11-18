/*global window, document */
/*jslint nomen: true, indent: 2, maxerr: 3 */
// The page of the iframes in which the visualisation tool
// (gadget_officejs_harness_ai_tool_visualisation.js) renders the ECharts
// option of the model. For a chart, it is served from the "chart_viewer" Web
// Section, whose Content-Security-Policy gives it an isolated origin (no
// access to the storage, cookies, DOM and scripts of the application), no
// network, and only the scripts of this site. The option is data, and if a
// string of it is shown as HTML by ECharts (eg. in a tooltip), no inline
// script or event handler of it runs. (For static HTML, the page is served
// from the "html_viewer" Web Section, without scripts: this script does not
// run, and the tool writes the HTML in the document.)
//
// It is not a renderJS gadget: the renderJS channel would let a script of
// this window call the methods of the application.
(function (window, document) {
  "use strict";

  function onMessage(event) {
    var data = event.data,
      element,
      chart;
    if (event.source !== window.parent || !data || data.type !== "harness_ai_chart" ||
        typeof data.option !== "object" || data.option === null) {
      return;
    }
    // Only the first option is rendered.
    window.removeEventListener("message", onMessage);
    element = document.querySelector(".chart");
    try {
      chart = window.echarts.init(element, null, {renderer: "canvas"});
      chart.setOption(data.option);
    } catch (error) {
      if (chart) {
        chart.dispose();
        chart = null;
      }
      element.className = "error";
      element.textContent = "The chart can not be shown: " + error;
    }
    window.addEventListener("resize", function () {
      if (chart) {
        chart.resize();
      }
    });
  }

  // Before the load event of this page, on which the tool sends the option.
  window.addEventListener("message", onMessage);
}(window, document));
