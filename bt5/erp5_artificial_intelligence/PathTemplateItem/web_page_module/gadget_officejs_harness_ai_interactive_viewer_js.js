/*global window, document */
/*jslint nomen: true, indent: 2, maxerr: 3 */
// The page of the iframes in which the visualisation tool
// (gadget_officejs_harness_ai_tool_visualisation.js) renders the interactive
// HTML of an "app" call. It is served from the "interactive_viewer" Web
// Section, whose Content-Security-Policy gives it an isolated (opaque) origin:
// no access to the storage, cookies, DOM and scripts of the application. The
// scripts of the HTML run and may load libraries from the allowed CDNs, under
// that policy.
//
// The errors of the app (a script that fails to load, eg. a wrong CDN URL, a
// JavaScript error, a rejected promise) are shown in a banner in the iframe,
// so the user sees what went wrong without opening the browser console. The
// handlers are injected as the first script of the written document (not kept
// on this window, which document.write resets), so they belong to the app
// document and run before its own scripts. "error" is caught in the capture
// phase so a failed <script>/<img>/<link> load (which does not bubble) is
// caught too.
//
// It is not a renderJS gadget: the renderJS channel would let a script of
// this window call the methods of the application.
(function (window, document) {
  "use strict";

  // Injected first in the app document, so it catches the errors of the app.
  var ERROR_SCRIPT = "<script>(function () {" +
    "  function showError(text) {" +
    "    var box = document.getElementById('harness_ai_error')," +
    "      holder = document.body || document.documentElement;" +
    "    if (!box && holder) {" +
    "      box = document.createElement('div');" +
    "      box.id = 'harness_ai_error';" +
    "      box.style.cssText = 'position:fixed;left:0;right:0;bottom:0;max-height:40%;" +
    "overflow:auto;z-index:2147483647;margin:0;padding:8px 12px;background:#B42318;" +
    "color:#fff;font:12px/1.4 monospace;white-space:pre-wrap';" +
    "      holder.appendChild(box);" +
    "    }" +
    "    if (box) { box.textContent += text + '\\n'; }" +
    "  }" +
    "  window.addEventListener('error', function (e) {" +
    "    var t = e.target;" +
    "    if (t && (t.src || t.href)) { showError('Failed to load: ' + (t.src || t.href)); }" +
    "    else { showError('Error: ' + (e.message || 'unknown') +" +
    "      (e.filename ? ' (' + e.filename + ':' + e.lineno + ')' : '')); }" +
    "  }, true);" +
    "  window.addEventListener('unhandledrejection', function (e) {" +
    "    var r = e.reason;" +
    "    showError('Unhandled promise rejection: ' + ((r && r.message) || r || 'unknown'));" +
    "  });" +
    "  document.addEventListener('securitypolicyviolation', function (e) {" +
    "    showError('Blocked by Content-Security-Policy: ' + (e.blockedURI || '') +" +
    "      ' (' + e.violatedDirective + ')');" +
    "  });" +
    "}());<\/script>";

  function withErrorHandler(html) {
    var match = (/<head[^>]*>/i).exec(html) || (/<html[^>]*>/i).exec(html);
    if (match) {
      return html.slice(0, match.index + match[0].length) + ERROR_SCRIPT +
        html.slice(match.index + match[0].length);
    }
    return ERROR_SCRIPT + html;
  }

  function onMessage(event) {
    var data = event.data;
    if (event.source !== window.parent || !data ||
        data.type !== "harness_ai_interactive" || typeof data.html !== "string") {
      return;
    }
    // Only the first HTML is rendered. document.write replaces this page
    // (this script included), so the listener is removed first.
    window.removeEventListener("message", onMessage);
    // Writes the HTML in this opaque-origin document: its inline scripts run
    // and its libraries load, under the policy of this Web Section, with no
    // access to the application (different origin).
    document.open();
    document.write(withErrorHandler(data.html));
    document.close();
  }

  // Before the load event of this page, on which the tool sends the HTML.
  window.addEventListener("message", onMessage);
}(window, document));
