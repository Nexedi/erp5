/*global window, rJS, RSVP */
/*jslint nomen: true, indent: 2, maxerr: 3 */
(function (window, rJS, RSVP) {
  "use strict";

  rJS(window)
    .declareMethod('ask', function (confirmation) {
      var gadget = this,
        dialog = gadget.element.querySelector("dialog");
      dialog.querySelector(".harness-ai-confirmation-title").textContent = confirmation.title || "";
      dialog.querySelector(".harness-ai-confirmation-detail").textContent = confirmation.detail || "";
      dialog.querySelector("[data-confirmation-choice='task']").textContent =
        confirmation.allow_task_label || "Allow for this task";
      dialog.showModal();
      return new RSVP.Promise(function (resolve) {
        gadget.resolve = resolve;
      });
    })
    .declareMethod('answer', function (choice) {
      var resolve = this.resolve;
      this.resolve = null;
      this.element.querySelector("dialog").close();
      if (resolve) {
        resolve(choice);
      }
    })
    .declareMethod('close', function () {
      var dialog = this.element.querySelector("dialog");
      this.resolve = null;
      if (dialog.open) {
        dialog.close();
      }
    })
    .onEvent('click', function (event) {
      var choice = event.target.getAttribute("data-confirmation-choice");
      if (choice) {
        return this.answer(choice);
      }
    }, false, false)
    .onEvent('cancel', function () {
      return this.answer("refuse");
    }, true, true);
}(window, rJS, RSVP));
