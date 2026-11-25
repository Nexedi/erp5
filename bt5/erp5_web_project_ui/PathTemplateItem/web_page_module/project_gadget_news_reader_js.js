/*jslint nomen: true, indent: 2, maxerr: 3, maxlen: 80 */
/*global window, rJS, RSVP, domsugar, jIO, URL, URLSearchParams */
(function (window, rJS, RSVP, domsugar, jIO, URL, URLSearchParams) {
  "use strict";

  var EXCERPT_LENGTH = 280,
    NO_NEWS_LABEL = "No news.";

  function padNumber(number) {
    return ('0' + number).slice(-2);
  }

  function formatDay(date) {
    return date.getFullYear() + '-' + padNumber(date.getMonth() + 1) + '-' +
      padNumber(date.getDate());
  }

  function formatTime(date) {
    return padNumber(date.getHours()) + ':' + padNumber(date.getMinutes());
  }

  function getElementText(item, tag_name) {
    var element = item.querySelector(tag_name);
    return element ? element.textContent : '';
  }

  function getExcerpt(html) {
    var text = rJS.parseDocumentStringOrFail(html, 'text/html')
      .body.textContent.trim();
    if (text.length > EXCERPT_LENGTH) {
      text = text.slice(0, EXCERPT_LENGTH);
      text = text.slice(0, text.lastIndexOf(' ')) + '…';
    }
    return text;
  }

  // n.jio_key of the item link is its thread or bug
  function getTopicKey(link) {
    return new URLSearchParams(new URL(link).hash.split('?')[1])
      .get('n.jio_key');
  }

  // Keep the latest item of each thread or bug, the feed is newest first
  function parseNewsList(rss_text) {
    var item_list = rJS.parseDocumentStringOrFail(rss_text, 'application/xml')
        .getElementsByTagName('item'),
      topic_dict = {},
      news_list = [],
      link,
      topic_key,
      i;
    for (i = 0; i < item_list.length; i += 1) {
      link = getElementText(item_list[i], 'link');
      topic_key = link ? getTopicKey(link) : getElementText(item_list[i],
                                                            'guid');
      if (!topic_dict.hasOwnProperty(topic_key)) {
        topic_dict[topic_key] = true;
        news_list.push({
          title: getElementText(item_list[i], 'title'),
          link: link,
          content: getExcerpt(getElementText(item_list[i], 'description')),
          date: new Date(getElementText(item_list[i], 'pubDate'))
        });
      }
    }
    return news_list;
  }

  function renderNewsLine(news) {
    var link_dict = {};
    if (news.link) {
      link_dict.href = news.link;
    }
    return domsugar('li', {'class': 'ui-li-has-count'}, [
      domsugar('a', link_dict, [
        news.title,
        domsugar('br'),
        domsugar('i', [domsugar('small', {text: news.content})]),
        ' ',
        domsugar('span', {'class': 'ui-li-count'}, [
          domsugar('time', {
            datetime: news.date.toISOString(),
            text: formatTime(news.date)
          })
        ])
      ])
    ]);
  }

  // One header and one list per day
  function renderNewsList(gadget, news_list, no_news_label) {
    var element_list = [],
      list_element,
      previous_day,
      day,
      i;
    for (i = 0; i < news_list.length; i += 1) {
      day = formatDay(news_list[i].date);
      if (day !== previous_day) {
        previous_day = day;
        list_element = domsugar('ul', {'class': 'document-listview'});
        element_list.push(
          domsugar('section', {'class': 'ui-content-header-plain', text: day}),
          list_element
        );
      }
      list_element.appendChild(renderNewsLine(news_list[i]));
    }
    if (element_list.length === 0) {
      element_list.push(domsugar('p', {text: no_news_label}));
    }
    domsugar(gadget.element, element_list);
  }

  rJS(window)
    .declareAcquiredMethod("getTranslationList", "getTranslationList")

    .declareMethod('render', function (options) {
      return this.changeState({feed_url: options.feed_url});
    })

    .onStateChange(function () {
      return this.renderAsynchronous();
    })

    .declareJob('renderAsynchronous', function () {
      var gadget = this;
      return new RSVP.Queue()
        .push(function () {
          return RSVP.all([
            jIO.util.ajax({
              type: "GET",
              url: gadget.state.feed_url,
              xhrFields: {withCredentials: true}
            }),
            gadget.getTranslationList([NO_NEWS_LABEL])
          ]);
        })
        .push(function (result_list) {
          renderNewsList(gadget,
                         parseNewsList(result_list[0].target.response),
                         result_list[1][0]);
        });
    })

    .declareMethod("getContent", function () {
      return {};
    })

    .declareMethod("checkValidity", function () {
      return true;
    });

}(window, rJS, RSVP, domsugar, jIO, URL, URLSearchParams));
