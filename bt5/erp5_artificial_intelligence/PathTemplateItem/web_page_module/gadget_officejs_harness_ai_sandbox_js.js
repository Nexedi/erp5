/*global window, rJS, RSVP, Worker, Blob, URL, setTimeout, clearTimeout */
/*jslint nomen: true, indent: 2, maxerr: 3 */
// The iframe gadget declared by the tool manager to run the jobs of the
// sandbox worker (runSandboxJob). It is served from the "sandbox" Web
// Section, whose Content-Security-Policy gives it an isolated origin (no
// access to the storage and cookies of the application) and no network.
// From that opaque origin, new Worker(url) fails (the worker script must be
// same-origin), so the worker is a blob that loads its scripts with
// importScripts(), allowed by the script-src 'self'. It inherits the origin
// and the Content-Security-Policy of this page.
(function (window, rJS, RSVP) {
  "use strict";

  var WORKER_URL = URL.createObjectURL(new Blob([
      // Loaded by the "chart_check" job only, when it is needed.
      "self.ECHARTS_URL = " + JSON.stringify(new URL("echarts6.min.js", window.location.href).href) + ";\n" +
      "importScripts(" + [
        "watr.js",
        "gadget_officejs_harness_ai_sandbox_worker.js"
      ].map(function (path) {
        return JSON.stringify(new URL(path, window.location.href).href);
      }).join(", ") + ");"
    ], {type: "text/javascript"})),
    JOB_ID = "sandbox_job",
    DEFAULT_TIMEOUT_MS = 10000,
    MAX_TIMEOUT_MS = 120000;

  rJS(window)
    // Runs one job in a new worker, stopped at its end, after timeout_ms or
    // when the call is cancelled: a job can not see what the previous ones
    // left.
    .declareMethod('render', function (kind, payload, timeout_ms) {
      var budget = Math.min(Math.max(Number(timeout_ms) || DEFAULT_TIMEOUT_MS, 100), MAX_TIMEOUT_MS),
        worker,
        timer;

      function stop() {
        clearTimeout(timer);
        if (worker) {
          worker.terminate();
        }
      }

      return new RSVP.Promise(function (resolve) {
        function finish(value) {
          stop();
          resolve(value);
        }
        worker = new Worker(WORKER_URL);
        worker.onmessage = function (event) {
          var reply = event.data;
          // A loaded library (eg. pdf.js, when it detects it is itself
          // running inside a Worker rather than a real main thread) can post
          // its own, unrelated messages on this same channel - only react to
          // a reply that actually matches the job this handler is waiting on.
          if (!reply || reply.id !== JOB_ID) {
            return;
          }
          finish(reply.ok ? reply.result : { ok: false, error: reply.error, stack: reply.stack });
        };
        worker.onerror = function (event) {
          finish({
            ok: false,
            error: "worker error: " + (event.message || "unknown") +
              (event.lineno ? " at line " + event.lineno + ":" + event.colno : "")
          });
        };
        timer = setTimeout(function () {
          finish({ ok: false, error: "execution exceeded " + budget + " ms and was terminated" });
        }, budget);
        worker.postMessage({ id: JOB_ID, kind: kind, payload: payload });
      }, stop);
    });
}(window, rJS, RSVP));
