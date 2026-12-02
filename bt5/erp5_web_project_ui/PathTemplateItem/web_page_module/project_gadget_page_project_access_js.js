/*jslint nomen: true, indent: 2, maxerr: 3, maxlen: 80 */
/*global window, rJS, RSVP */
(function (window, rJS, RSVP) {
  "use strict";

  var WEB_SITE_JIO_KEY = "web_site_module/project_management",
    VIEW_LIST = [
      {title: "Projects", erp5_action: "project_view_project_list"},
      {title: "News", erp5_action: "project_view_news"}
    ];

  rJS(window)
    .declareAcquiredMethod("getTranslationList", "getTranslationList")
    .declareAcquiredMethod("updateHeader", "updateHeader")

    // The access gadget titles every view "Home": show the view title instead
    .allowPublicAcquisition("updateHeader", function (argument_list) {
      var options = argument_list[0];
      if (this.state.view_title) {
        options.page_title = this.state.view_title;
      }
      return this.updateHeader(options);
    })

    .declareMethod('triggerSubmit', function () {
      var argument_list = arguments;
      return this.getDeclaredGadget('access')
        .push(function (access_gadget) {
          return access_gadget.triggerSubmit.apply(access_gadget,
                                                   argument_list);
        });
    })

    .declareMethod('render', function (options) {
      var gadget = this,
        action_list;
      return new RSVP.Queue()
        .push(function () {
          return gadget.getTranslationList(VIEW_LIST.map(function (view) {
            return view.title;
          }));
        })
        .push(function (title_list) {
          action_list = VIEW_LIST.map(function (view, i) {
            return {
              title: title_list[i],
              jio_key: WEB_SITE_JIO_KEY,
              erp5_action: view.erp5_action
            };
          });
          return gadget.changeState({
            view_title: (action_list[options.view] || {}).title
          });
        })
        .push(function () {
          return gadget.getDeclaredGadget('access');
        })
        .push(function (access_gadget) {
          return access_gadget.render(options, action_list);
        });
    });

}(window, rJS, RSVP));
