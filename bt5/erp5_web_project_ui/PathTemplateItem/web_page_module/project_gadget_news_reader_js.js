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

  // The n.* parameters of the item link, to open it in the current app
  function getNewsCommand(link) {
    var options = {};
    new URLSearchParams(new URL(link).hash.split('?')[1])
      .forEach(function (value, key) {
        if (key.indexOf('n.') === 0) {
          options[key.slice(2)] = value;
        }
      });
    return {command: 'push_history', options: options};
  }

  // Keep the latest item of each thread or bug, the feed is newest first
  function parseNewsList(rss_text) {
    var item_list = rJS.parseDocumentStringOrFail(rss_text, 'application/xml')
        .getElementsByTagName('item'),
      topic_dict = {},
      news_list = [],
      link,
      command,
      topic_key,
      i;
    for (i = 0; i < item_list.length; i += 1) {
      link = getElementText(item_list[i], 'link');
      command = link ? getNewsCommand(link) : undefined;
      topic_key = command ? command.options.jio_key
                          : getElementText(item_list[i], 'guid');
      if (!topic_dict.hasOwnProperty(topic_key)) {
        topic_dict[topic_key] = true;
        news_list.push({
          title: getElementText(item_list[i], 'title'),
          command: command,
          content: getExcerpt(getElementText(item_list[i], 'description')),
          date: new Date(getElementText(item_list[i], 'pubDate'))
        });
      }
    }
    return news_list;
  }

  function setNewsHref(gadget, news_list) {
    var linked_list = news_list.filter(function (news) {
      return news.command;
    });
    return gadget.getUrlForList(linked_list.map(function (news) {
      return news.command;
    }))
      .push(function (url_list) {
        linked_list.forEach(function (news, i) {
          news.href = url_list[i];
        });
        return news_list;
      });
  }

  function renderNewsLine(news) {
    var link_dict = {};
    if (news.href) {
      link_dict.href = news.href;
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
    .declareAcquiredMethod("getUrlForList", "getUrlForList")

    .declareMethod('render', function (options) {
      return this.changeState({
        feed_url: new URL(options.feed_url, window.location.href).href
      });
    })

    .onStateChange(function () {
      return this.renderAsynchronous();
    })

    .declareJob('renderAsynchronous', function () {
      var gadget = this,
        no_news_label;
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
          no_news_label = result_list[1][0];
          return setNewsHref(gadget,
                             parseNewsList(result_list[0].target.response));
        })
        .push(function (news_list) {
          renderNewsList(gadget, news_list, no_news_label);
        });
    })

    .declareMethod("getContent", function () {
      return {};
    })

    .declareMethod("checkValidity", function () {
      return true;
    });

}(window, rJS, RSVP, domsugar, jIO, URL, URLSearchParams));
