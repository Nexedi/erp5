/*jslint nomen: true, indent: 2, maxerr: 3, maxlen: 80 */
/*global rJS, RSVP, window, navigator*/
(function (rJS, RSVP, window, navigator) {
  "use strict";

  var COPY_LABEL = "Copy to Clipboard",
    COPIED_LABEL = "Copied",
    GENERATE_LABEL = "RSS feed of all your forums",
    LOADING_LABEL = "Loading RSS link...",
    ERROR_LABEL = "Fail to load RSS link. Please try again later.",
    OPML_LABEL = "Export all forum feeds (OPML)",
    LABEL_LIST = [COPY_LABEL, COPIED_LABEL, GENERATE_LABEL, LOADING_LABEL,
                  ERROR_LABEL, OPML_LABEL],
    BUTTON_CLASS = "ui-btn-icon-left",
    RSS_URL_SCRIPT = "DiscussionForum_getRssAccessUrlAsJSON";

  function getTranslationDict(gadget, label_list) {
    return gadget.getTranslationList(label_list)
      .push(function (translation_list) {
        var i,
          translation_dict = {};
        for (i = 0; i < label_list.length; i += 1) {
          translation_dict[label_list[i]] = translation_list[i];
        }
        return translation_dict;
      });
  }

  function generateRssUrl(gadget) {
    return gadget.changeState({status: LOADING_LABEL})
      .push(function () {
        return gadget.getSetting("hateoas_url");
      })
      .push(function (hateoas_url) {
        return gadget.jio_getAttachment(
          "erp5",
          hateoas_url + gadget.state.jio_key + "/" + gadget.state.url_script,
          {format: "json"}
        );
      })
      .push(function (result) {
        return gadget.changeState({status: "", rss_url: result.rss_url});
      }, function (error) {
        return gadget.changeState({status: ERROR_LABEL})
          .push(function () {
            throw error;
          });
      });
  }

  function copyRssUrl(gadget) {
    return new RSVP.Queue()
      .push(function () {
        return navigator.clipboard.writeText(gadget.state.rss_url);
      })
      .push(function () {
        return gadget.notifyChange({
          "message": gadget.state.translation_dict[COPIED_LABEL],
          "status": "success"
        });
      });
  }

  rJS(window)
    .declareAcquiredMethod("getTranslationList", "getTranslationList")
    .declareAcquiredMethod("notifyChange", "notifyChange")
    .declareAcquiredMethod("getSetting", "getSetting")
    .declareAcquiredMethod("jio_getAttachment", "jio_getAttachment")

    // No parent handles the url field notifications outside a form
    .allowPublicAcquisition("notifyFocus", function () {
      return;
    })
    .allowPublicAcquisition("notifyBlur", function () {
      return;
    })
    .allowPublicAcquisition("notifyValid", function () {
      return;
    })
    .allowPublicAcquisition("notifyInvalid", function () {
      return;
    })

    .declareMethod('render', function (options) {
      var gadget = this,
        generate_label = options.generate_label || GENERATE_LABEL;
      return getTranslationDict(gadget, LABEL_LIST.concat([generate_label]))
        .push(function (translation_dict) {
          return gadget.changeState({
            rss_url: options.rss_url || "",
            jio_key: options.jio_key || "",
            url_script: options.url_script || RSS_URL_SCRIPT,
            generate_label: translation_dict[generate_label],
            opml_url: options.opml_url || "",
            status: "",
            translation_dict: translation_dict
          });
        });
    })

    .onStateChange(function () {
      var gadget = this,
        translation_dict = gadget.state.translation_dict,
        button = gadget.element.querySelector('button'),
        opml_link = gadget.element.querySelector('a[download]'),
        field_element = gadget.element.querySelector('div');

      opml_link.hidden = !gadget.state.opml_url;
      if (gadget.state.opml_url) {
        opml_link.href = gadget.state.opml_url;
        opml_link.textContent = translation_dict[OPML_LABEL];
      }
      if (gadget.state.status) {
        button.textContent = translation_dict[gadget.state.status];
        return;
      }
      if (!gadget.state.rss_url) {
        field_element.hidden = true;
        button.className = BUTTON_CLASS + " ui-icon-rss";
        button.textContent = gadget.state.generate_label;
        return;
      }
      field_element.hidden = false;
      button.className = BUTTON_CLASS + " ui-icon-copy";
      button.textContent = translation_dict[COPY_LABEL];
      return gadget.getDeclaredGadget('text_field')
        .push(function (text_gadget) {
          return text_gadget.render({
            value: gadget.state.rss_url
          });
        });
    })

    .onEvent('click', function (evt) {
      var gadget = this;

      if (evt.target.tagName !== 'BUTTON') {
        return;
      }
      evt.preventDefault();

      if (gadget.state.status === LOADING_LABEL) {
        return;
      }
      if (gadget.state.rss_url) {
        return copyRssUrl(gadget);
      }
      return generateRssUrl(gadget);
    }, false, false);

}(rJS, RSVP, window, navigator));