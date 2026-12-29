# -*- coding: utf-8 -*-
##############################################################################
#
# Copyright (c) 2026 Nexedi SA and Contributors. All Rights Reserved.
#
# This program is Free Software; you can redistribute it and/or
# modify it under the terms of the GNU General Public License
# as published by the Free Software Foundation; either version 2
# of the License, or (at your option) any later version.
#
##############################################################################

"""Positive-path coverage for the project-app RSS feed deep-link.

The feed form DiscussionForum_viewLatestPostListAsRSS lives in erp5_discussion,
but its item <link> is the project-app push_history_stored_state deep-link built
by the erp5_web_project_ui provider DiscussionPost_getAppItemRSSUrl, which
self-derives the app base from the request (portal.absolute_url()). erp5_discussion
deliberately does NOT depend on erp5_web_project_ui (its own test asserts the
decoupled case), so the deep-link is exercised here, where the provider is present.
"""

import json
import os
import time
import unittest
from collections import OrderedDict
from xml.dom.minidom import parseString
from DateTime import DateTime
from six.moves.urllib.parse import parse_qs, urlparse
from zExceptions import NotFound
import Products.ERP5.tests
from Products.ERP5Type.tests.ERP5TypeTestCase import ERP5TypeTestCase
from Products.ERP5Type.tests.utils import FileUpload


def getNodeContent(node):
  return node.childNodes[0].nodeValue


def getSubnodeContent(node, tag_name, index=0):
  try:
    return getNodeContent(node.getElementsByTagName(tag_name)[index])
  except IndexError:
    return None


class TestWebProjectForumRSS(ERP5TypeTestCase):
  """Project-app RSS feed deep-link (requires erp5_web_project_ui)."""

  def getTitle(self):
    return "Test Web Project Forum RSS"

  def getBusinessTemplateList(self):
    return ('erp5_web_project_ui', 'erp5_web_project_ui_test',
            'erp5_access_token')

  def beforeTearDown(self):
    self.abort()
    for module in (self.portal.discussion_thread_module,
                   self.portal.discussion_forum_module,
                   self.portal.bug_module):
      module.manage_delObjects(list(module.objectIds()))
    self.tic()

  def _createForumThreadWithPosts(self, n_posts=2):
    """Published group-predicate forum + one shared thread with n_posts posts."""
    portal = self.portal
    existing = set(portal.discussion_thread_module.objectIds())
    group = portal.portal_categories.group.newContent(
      portal_type='Category', title='RSS Feed Group')
    forum = portal.getDefaultModule("Discussion Forum").newContent(
      portal_type="Discussion Forum")
    forum.setMultimembershipCriterionBaseCategoryList(['group'])
    forum.setMembershipCriterionCategoryList([group.getRelativeUrl()])
    forum.edit(criterion_property=("portal_type",))
    forum.setCriterion("portal_type", ["Discussion Thread"])
    forum.publish()
    forum.DiscussionForum_createNewDiscussionThread('rss-feed-thread', 'first post')
    self.tic()
    thread, = [x for x in portal.discussion_thread_module.objectValues()
               if x.getId() not in existing]
    for i in range(n_posts - 1):
      thread.DiscussionThread_createNewDiscussionPost(
        title='reply %d' % (i + 1), text_content='reply body %d' % (i + 1))
    self.tic()
    return forum, thread

  def test_rss_feed_link_uses_push_history_stored_state(self):
    """Each item <link> is the project-app push_history_stored_state deep-link
    seeding the forum (p.jio_key) and targeting the thread + last_post."""
    forum, thread = self._createForumThreadWithPosts(n_posts=2)
    # the item <link> self-derives the app base from the request (portal.absolute_url())
    base = self.portal.absolute_url()
    doc = parseString(forum.DiscussionForum_viewLatestPostListAsRSS())
    links = [x for x in
             (getSubnodeContent(i, 'link')
              for i in doc.getElementsByTagName('item'))
             if x]
    self.assertTrue(links, 'feed items must have a project-app <link>')
    for link in links:
      self.assertIn('#!push_history_stored_state', link)
      self.assertIn(base, link)
      self.assertIn('p.jio_key=%s' % forum.getRelativeUrl(), link)
      self.assertIn('n.jio_key=%s' % thread.getRelativeUrl(), link)
      self.assertIn('n.last_post=', link)

  def test_app_reply_url_opens_the_reply_dialog(self):
    """The router finds the dialog by action name, and p.* is where Cancel
    goes back: the thread at the post."""
    _, thread = self._createForumThreadWithPosts(n_posts=1)
    post, = thread.objectValues(portal_type='Discussion Post')
    thread_url = thread.getRelativeUrl()
    self.assertEqual(
      '%s/#!display_erp5_dialog_with_history?p.jio_key=%s&p.page=form&'
      'p.view=view&p.last_post=1&n.jio_key=%s&n.page=add_discussion_post'
      % (self.portal.absolute_url(), thread_url, thread_url),
      post.DiscussionPost_getAppReplyUrl())
    self.assertIn('add_discussion_post',
                  [x.getReference() for x in
                   self.portal.portal_types['Discussion Thread']
                       .getActionInformationList()])

  def test_rss_feed_link_targets_the_post_position(self):
    """Each item <link> carries the rank of its post in the thread, so it does
    not change when later posts arrive (readers would show them as unread)."""
    now = DateTime()
    with self.pinDateTime(now - 3 / 1440.):
      forum, thread = self._createForumThreadWithPosts(n_posts=1)
    for minutes_ago in (2, 1):
      with self.pinDateTime(now - minutes_ago / 1440.):
        thread.DiscussionThread_createNewDiscussionPost(
          title='reply', text_content='reply body')
    self.tic()
    post_list = sorted(thread.objectValues(portal_type='Discussion Post'),
                       key=lambda post: post.getCreationDate())
    doc = parseString(forum.DiscussionForum_viewLatestPostListAsRSS())
    link_dict = {getSubnodeContent(item, 'guid'): getSubnodeContent(item, 'link')
                 for item in doc.getElementsByTagName('item')}
    self.assertEqual(3, len(link_dict))
    for position, post in enumerate(post_list, 1):
      self.assertTrue(
        link_dict[post.getRelativeUrl()].endswith('&n.last_post=%d' % position))

  def test_thread_url_helper_builds_push_history_jio_key(self):
    """ListBox_getDiscussionThreadUrl (the SPA thread-row link) returns a
    push_history command whose jio_key is the thread relative url."""
    _, thread = self._createForumThreadWithPosts(n_posts=2)
    brain, = self.portal.portal_catalog(uid=thread.getUid())
    url_dict = self.portal.ListBox_getDiscussionThreadUrl(brain, url_dict=True)
    self.assertEqual('push_history', url_dict['command'])
    self.assertEqual(thread.getRelativeUrl(), url_dict['options']['jio_key'])

  def test_thread_last_post_url_helper_carries_post_count(self):
    """ListBox_getDiscussionThreadLastPostUrl adds last_post == the thread post
    count: the page the SPA/RSS deep-link jumps to. A wrong count silently
    sends the reader to the wrong page."""
    _, thread = self._createForumThreadWithPosts(n_posts=3)
    brain, = self.portal.portal_catalog(uid=thread.getUid())
    url_dict = self.portal.ListBox_getDiscussionThreadLastPostUrl(
      brain, url_dict=True)
    self.assertEqual(thread.getRelativeUrl(), url_dict['options']['jio_key'])
    self.assertEqual(3, thread.DiscussionThread_getDiscussionPostCount())
    self.assertEqual(3, url_dict['options']['last_post'])

  def test_last_post_widget_helpers_resolve_post_and_author(self):
    """The last-post / author SPA widgets are thin wrappers over
    DiscussionThread_getLastPost and DiscussionPost_getAuthorDict; assert those
    resolve a Discussion Post in the thread and an author dict with its keys."""
    _, thread = self._createForumThreadWithPosts(n_posts=2)
    last_post = thread.DiscussionThread_getLastPost()
    self.assertNotEqual(None, last_post)
    self.assertEqual('Discussion Post', last_post.getPortalType())
    self.assertEqual(thread.getRelativeUrl(),
                     last_post.getParentValue().getRelativeUrl())
    author_dict = last_post.DiscussionPost_getAuthorDict()
    for key in ('author_title', 'author_url', 'author_signature',
                'author_thumbnail_url'):
      self.assertIn(key, author_dict)
    self.assertTrue(author_dict['author_title'])

  def test_filter_project_actions_promotes_project_view_regardless_of_order(self):
    """Base_filterProjectActions must expose the project_view actions as
    object_view even when object_view is iterated AFTER project_view: the
    dict-order case that blanked the SPA (empty _links.view) before the fix."""
    project_view_action_list = [
      {'id': 'project_view', 'title': 'Discussion Threads'}]
    # OrderedDict forces the previously-crashing order: object_view inserted last.
    actions = OrderedDict()
    actions['project_view'] = project_view_action_list
    actions['object_view'] = [{'id': 'view', 'title': 'View'},
                              {'id': 'view_rss', 'title': 'RSS'}]
    result = self.portal.Base_filterProjectActions(actions=actions)
    self.assertEqual([{'id': 'view', 'title': 'Discussion Threads'}],
                     result['object_view'])
    self.assertNotIn('project_view', result)

  def test_filter_project_actions_merges_project_view_named_object_view(self):
    """object_view actions whose id contains 'project_view' are kept alongside
    the project_view category actions, not dropped by it - and the merge is the
    same in both iteration orders."""
    project_view_action_list = [{'id': 'project_view', 'title': 'View'}]
    object_view_action_list = [{'id': 'view', 'title': 'Standard'},
                               {'id': 'project_view_extra', 'title': 'Extra'}]
    expected_id_list = ['project_view_extra', 'view']
    for category_name_list in (('project_view', 'object_view'),
                               ('object_view', 'project_view')):
      actions = OrderedDict()
      for category_name in category_name_list:
        actions[category_name] = (project_view_action_list
                                  if category_name == 'project_view'
                                  else object_view_action_list)
      result = self.portal.Base_filterProjectActions(actions=actions)
      self.assertEqual(
        expected_id_list,
        sorted(action['id'] for action in result['object_view']),
        'wrong object_view for iteration order %r' % (category_name_list,))
      self.assertNotIn('project_view', result)

  def test_filter_project_actions_renames_project_view_to_view(self):
    """The app default view action must reach the client as 'view': the panel
    highlights on name === 'view' and Base_redirect hardcodes that form id. The
    standard ERP5 'view' action must not survive next to it."""
    actions = {'project_view': [{'id': 'project_view', 'title': 'Threads'}],
               'object_view': [{'id': 'view', 'title': 'Standard'},
                               {'id': 'view_rss', 'title': 'RSS'}]}
    result = self.portal.Base_filterProjectActions(actions=actions)
    self.assertEqual([{'id': 'view', 'title': 'Threads'}],
                     result['object_view'])

  def test_filter_project_actions_rename_does_not_mutate_source_action(self):
    """The rename must work on a copy: the action dicts belong to the caller
    (listFilteredActionsFor), so renaming them in place would be a side effect
    on the input rather than on the filtered result."""
    project_view_action = {'id': 'project_view', 'title': 'Threads'}
    actions = {'project_view': [project_view_action]}
    result = self.portal.Base_filterProjectActions(actions=actions)
    self.assertEqual('view', result['object_view'][0]['id'])
    self.assertEqual('project_view', project_view_action['id'])

  def test_filter_project_actions_rename_keeps_project_view_editor(self):
    """Only the exact id project_view is renamed: project_view_editor is
    resolved by name from _links.view by the project page gadget."""
    actions = {'project_view': [{'id': 'project_view'},
                                {'id': 'project_view_editor'}]}
    result = self.portal.Base_filterProjectActions(actions=actions)
    self.assertEqual(['view', 'project_view_editor'],
                     [action['id'] for action in result['object_view']])

  def test_filter_project_actions_rename_deduplicates_object_view(self):
    """Two project_view actions merged from both categories collapse into one
    'view'. Base_filterDuplicateActions must not be relied on for this: it only
    runs when hasDuplicateActions fires and is cached per (portal_type, user)."""
    actions = OrderedDict()
    actions['object_view'] = [{'id': 'project_view', 'title': 'From object'},
                              {'id': 'view'}]
    actions['project_view'] = [{'id': 'project_view', 'title': 'From project'}]
    result = self.portal.Base_filterProjectActions(actions=actions)
    self.assertEqual([{'id': 'view', 'title': 'From object'}],
                     result['object_view'])

  def test_project_extra_view_actions_are_registered(self):
    """The project page resolves its milestone / document / activity views by
    name from _links.view instead of building hateoas URLs by hand, so these
    actions must exist on the Project portal type, in the project_view category
    (the filter script merges it into object_view) and with ids that survive the
    project_view -> view rename."""
    action_dict = dict(
      (action.getReference(), action.getActionType())
      for action in self.portal.portal_types.Project.getActionInformationList())
    for action_id in ('project_view_milestone_list',
                      'project_view_document_list',
                      'project_view_activity_list'):
      self.assertIn(action_id, action_dict)
      self.assertEqual('project_view', action_dict[action_id])

  def test_quick_overview_gadget_field_default_is_not_empty(self):
    """Project_viewQuickOverview holds a single GadgetField, and in non-editable
    mode isNonEmptyNonEditableField drops every field with an empty default -
    which renders the whole project page blank. The non-empty default is the
    workaround (same as DiscussionThread_viewPostList/my_posts), so guard it."""
    field = self.portal.portal_skins.erp5_web_project \
                .Project_viewQuickOverview.my_info_gadget_field
    self.assertNotEqual('', field.get_value('default'))

  def test_project_management_default_view_action_reference_is_view(self):
    """Half of the fix lives in the site configuration: the client sends this
    value as _view= on every jio_getAttachment(id, 'view'), so it must match the
    renamed action id or no form is embedded."""
    self.assertEqual(
      'view',
      self.portal.web_site_module.project_management.getLayoutProperty(
        'configuration_default_view_action_reference'))

  def test_filter_project_actions_without_project_view_falls_back_to_view(self):
    """A portal type contributing no project_view action (Person is one) must
    keep the standard 'view' action: an empty object_view leaves _links.view
    unset and the form gadget crashes on ensureArray(_links.view)[0].href."""
    standard_view_action = {'id': 'view'}
    actions = {'object_view': [standard_view_action, {'id': 'view_rss'}]}
    result = self.portal.Base_filterProjectActions(actions=actions)
    self.assertEqual([standard_view_action], result['object_view'])

  def test_filter_project_actions_fallback_ignores_empty_project_view(self):
    """The fallback keys off the merged object_view being empty, not off the
    project_view category being absent, so an empty project_view still falls
    back - and it is order-insensitive like the merge itself."""
    standard_view_action = {'id': 'view'}
    for category_name_list in (('project_view', 'object_view'),
                               ('object_view', 'project_view')):
      actions = OrderedDict()
      for category_name in category_name_list:
        actions[category_name] = ([]
                                  if category_name == 'project_view'
                                  else [standard_view_action])
      result = self.portal.Base_filterProjectActions(actions=actions)
      self.assertEqual(
        [standard_view_action], result['object_view'],
        'wrong object_view for iteration order %r' % (category_name_list,))

  def test_filter_project_actions_fallback_needs_a_standard_view_action(self):
    """The fallback only restores the action whose id is exactly 'view'; with
    no such action object_view stays empty, as before this fix."""
    actions = {'object_view': [{'id': 'view_rss'}, {'id': 'view_history'}]}
    result = self.portal.Base_filterProjectActions(actions=actions)
    self.assertEqual([], result['object_view'])

  def test_generate_rss_link_action_is_registered(self):
    """The action is how a reader gets the personal feed URL to paste in a feed
    reader; the panel builds its Actions section from action_object_jio_action,
    so a wrong category makes it unreachable in the app."""
    action_dict = dict(
      (action.getReference(), action.getActionType())
      for action in self.portal.portal_types['Discussion Forum']
                        .getActionInformationList())
    self.assertEqual('object_jio_action', action_dict['generate_rss_link'])

  def test_filter_project_actions_keeps_generate_rss_link(self):
    """Base_filterProjectActions drops some jio actions by id; the new one must
    survive, otherwise the panel never shows it in the app."""
    generate_action = {'id': 'generate_rss_link'}
    actions = {'object_jio_action': [generate_action, {'id': 'post_query'}]}
    result = self.portal.Base_filterProjectActions(actions=actions)
    self.assertEqual([generate_action], result['object_jio_action'])

  def test_rss_link_gadget_is_served_by_the_app(self):
    """The browser resolves the GadgetField url against the app root, so each
    file the gadget links has to be reachable as a web page reference the way
    every other gadget of this bt5 is - a rename or a missing publication makes
    the field render an empty box with no server-side error. The gadget reuses
    the app stylesheet instead of shipping its own. Both the forum view and the
    action dialog embed the same gadget."""
    skin_folder = self.portal.portal_skins.erp5_web_project
    for form in (skin_folder.DiscussionForum_viewGenerateRssLinkDialog,
                 skin_folder.DiscussionForum_viewThreadProject):
      self.assertEqual('gadget_project_rss_link.html',
                       form.rss_link_gadget.get_value('gadget_url'),
                       form.getId())
    web_site = self.portal.web_site_module.project_management
    for reference in ('gadget_project_rss_link.html',
                      'gadget_project_rss_link.js',
                      'gadget_erp5_page_project.css'):
      self.assertNotEqual(None, web_site.getDocumentValue(reference), reference)

  def test_rss_link_gadget_is_in_the_precache_manifest(self):
    """The manifest is what gets precached, and it is also the list
    Base_getTranslationSourceFileList feeds the data-i18n extraction from - a
    prerequisite for translating the gadget labels, though not enough on its own:
    project_management sets no configuration_translation_gadget_url, so the app
    has no translation data script of its own to update (plan doc, Task 7)."""
    url_list = self.portal.WebSection_getWebProjectPrecacheManifestList()
    for url in ('gadget_project_rss_link.html',
                'gadget_project_rss_link.js'):
      self.assertIn(url, url_list)

  def test_forum_view_does_not_generate_an_access_token(self):
    """Minting a Restricted Access Token is a write, and it happens only on the
    reader's click, like the old forum's generate button. Rendering the forum
    view must only hand the gadget the jio_key it calls on click: evaluating the
    field creates nothing and runs no token query. The forum page offers the
    all-forums feed of the forum_feed section, not a per-forum one."""
    forum, _ = self._createForumThreadWithPosts(n_posts=1)
    token_id_list = list(self.portal.access_token_module.objectIds())
    field = forum.DiscussionForum_viewThreadProject.rss_link_gadget
    self.assertEqual(
      [('jio_key', self._getForumFeedSection().getRelativeUrl()),
       ('url_script', 'WebSection_getForumFeedRssAccessUrlAsJSON'),
       ('opml_url', '%s/WebSection_viewForumFeedListAsOPML'
                    % self._getForumFeedSection().absolute_url())],
      field.get_value('renderjs_extra'))
    self.assertEqual(token_id_list,
                     list(self.portal.access_token_module.objectIds()))

  def test_rss_url_endpoint_answers_json(self):
    """The gadget's click handler reads {"rss_url": ...} out of
    DiscussionForum_getRssAccessUrlAsJSON; the wrapper must keep that shape on
    both branches of DiscussionForum_getRssAccessUrl (token or plain url)."""
    forum, _ = self._createForumThreadWithPosts(n_posts=1)
    result = json.loads(forum.DiscussionForum_getRssAccessUrlAsJSON())
    self.assertIn('DiscussionForum_viewLatestPostListAsRSS',
                  result['rss_url'])

  def test_rss_access_url_for_non_manager_reader(self):
    """A reader is only Owner of the token it mints, and validation_workflow's
    validated state drops Owner from 'Access contents information' (it does not
    acquire either), so reading the token id after validate() raises
    Unauthorized: the feed URL has to be built while the token is still draft.
    Only a Manager gets through the wrong order, which is why the other tests
    here never saw it."""
    forum, _ = self._createForumThreadWithPosts(n_posts=1)
    token_module = self.portal.access_token_module
    existing_token_id_list = list(token_module.objectIds())
    login_reference = 'rss-reader-login'
    person = self.portal.person_module.newContent(
      portal_type='Person', reference='TESTP-rss-reader')
    person.manage_setLocalRoles(person.getUserId(), ['Auditor'])
    person.newContent(portal_type='Assignment').open()
    person.newContent(portal_type='ERP5 Login',
                      reference=login_reference).validate()
    # in production this Author comes from the access_token_module local roles
    token_module.manage_addLocalRoles(person.getUserId(), ['Author'])
    self.tic()

    self.loginByUserName(login_reference)
    try:
      result = json.loads(forum.DiscussionForum_getRssAccessUrlAsJSON())
    finally:
      self.login()

    rss_url = result['rss_url']
    token, = [x for x in token_module.objectValues()
              if x.getId() not in existing_token_id_list]
    self.assertEqual('validated', token.getValidationState())
    self.assertIn('access_token=%s' % token.getId(), rss_url)
    self.assertIn('access_token_secret=%s' % token.getReference(), rss_url)

  def _getForumFeedSection(self):
    return self.portal.web_site_module.project_management.forum_feed

  def _createDraftThreadWithPost(self):
    thread = self.portal.discussion_thread_module.newContent(
      portal_type='Discussion Thread', title='draft thread')
    post = thread.newContent(portal_type='Discussion Post', title='draft post')
    self.tic()
    self.assertEqual('draft', thread.getValidationState())
    return post

  def test_forum_feed_list_covers_every_forum(self):
    """The aggregated feed is not scoped to one forum: posts of threads from
    two different forums come back together, newest first."""
    _, thread_a = self._createForumThreadWithPosts(n_posts=2)
    _, thread_b = self._createForumThreadWithPosts(n_posts=1)
    post_list = self._getForumFeedSection().WebSection_getLatestForumPostList()
    self.assertEqual(
      sorted(x.getRelativeUrl() for x in
             thread_a.objectValues() + thread_b.objectValues()),
      sorted(x.getRelativeUrl() for x in post_list))
    # catalog modification_date has second precision: posts of one second tie
    date_list = [int(x.getObject().getModificationDate().timeTime())
                 for x in post_list]
    self.assertEqual(sorted(date_list, reverse=True), date_list)

  def test_forum_feed_list_skips_posts_of_unlisted_threads(self):
    """Discussion Post has no workflow of its own, so the thread state is
    applied by the second query: a post of a draft thread must not appear."""
    _, thread = self._createForumThreadWithPosts(n_posts=1)
    draft_post = self._createDraftThreadWithPost()
    url_list = [x.getRelativeUrl() for x in
                self._getForumFeedSection().WebSection_getLatestForumPostList()]
    self.assertNotIn(draft_post.getRelativeUrl(), url_list)
    self.assertEqual([x.getRelativeUrl() for x in thread.objectValues()],
                     url_list)

  def test_forum_feed_list_limit_and_size_accept_strings(self):
    """The listbox passes limit and size from the URL, so they arrive as
    strings; the smaller of the two wins."""
    self._createForumThreadWithPosts(n_posts=3)
    section = self._getForumFeedSection()
    self.assertEqual(3, len(section.WebSection_getLatestForumPostList()))
    self.assertEqual(2, len(section.WebSection_getLatestForumPostList(limit='2')))
    self.assertEqual(
      1, len(section.WebSection_getLatestForumPostList(limit='2', size='1')))

  def test_forum_feed_rss_links_open_each_post_in_its_own_forum(self):
    """Items come from several forums; each <link> must seed the history with
    the forum of that post (p.jio_key) so the top bar leads back to it."""
    forum_a, thread_a = self._createForumThreadWithPosts(n_posts=1)
    forum_b, thread_b = self._createForumThreadWithPosts(n_posts=1)
    doc = parseString(
      self._getForumFeedSection().WebSection_viewLatestForumPostListAsRSS())
    link_list = [getSubnodeContent(x, 'link')
                 for x in doc.getElementsByTagName('item')]
    self.assertEqual(2, len(link_list))
    for forum, thread in ((forum_a, thread_a), (forum_b, thread_b)):
      link, = [x for x in link_list
               if 'n.jio_key=%s&' % thread.getRelativeUrl() in x]
      self.assertIn('#!push_history_stored_state', link)
      self.assertIn('p.jio_key=%s&' % forum.getRelativeUrl(), link)

  def _getForumFeedTitleDict(self):
    doc = parseString(
      self._getForumFeedSection().WebSection_viewLatestForumPostListAsRSS())
    return {getSubnodeContent(x, 'guid'): getSubnodeContent(x, 'title')
            for x in doc.getElementsByTagName('item')}

  def test_forum_feed_rss_titles_start_with_the_forum(self):
    """Items come from several forums: the title tells which one."""
    expected_dict = {}
    for forum_title in ('Forum A', 'Forum B & C'):
      forum, thread = self._createForumThreadWithPosts(n_posts=1)
      forum.setTitle(forum_title)
      post, = thread.objectValues(portal_type='Discussion Post')
      expected_dict[post.getRelativeUrl()] = '[%s] %s' % (
        forum_title, post.getTitle())
    self.tic()
    self.assertEqual(expected_dict, self._getForumFeedTitleDict())

  def test_forum_feed_rss_title_without_forum_is_the_post_title(self):
    forum, thread = self._createForumThreadWithPosts(n_posts=1)
    post, = thread.objectValues(portal_type='Discussion Post')
    self.portal.discussion_forum_module.manage_delObjects([forum.getId()])
    self.tic()
    self.assertEqual({post.getRelativeUrl(): post.getTitle()},
                     self._getForumFeedTitleDict())

  def test_forum_feed_section_is_wired_to_forum_page_and_link_page(self):
    """The forum view field and the Web Section project_view action both name
    the section by its relative url; a rename on either side breaks the link
    silently, and the link page must hand the gadget the aggregated endpoint
    without minting a token on render."""
    section = self._getForumFeedSection()
    relative_url = 'web_site_module/project_management/forum_feed'
    self.assertEqual(relative_url, section.getRelativeUrl())
    self.assertEqual('Web Section', section.getPortalType())
    forum_field = self.portal.DiscussionForum_viewThreadProject.rss_link_gadget
    self.assertIn(('jio_key', relative_url),
                  forum_field.get_value('renderjs_extra'))
    action, = [x for x in self.portal.portal_types['Web Section']
                                   .getActionInformationList()
               if x.getReference() == 'project_view']
    self.assertIn(relative_url, action.getConditionText())
    self.assertIn('WebSection_viewForumFeedProject', action.getActionText())
    token_id_list = list(self.portal.access_token_module.objectIds())
    field = section.WebSection_viewForumFeedProject.rss_link_gadget
    self.assertEqual('gadget_project_rss_link.html', field.get_value('gadget_url'))
    self.assertEqual(
      [('jio_key', relative_url),
       ('url_script', 'WebSection_getForumFeedRssAccessUrlAsJSON')],
      field.get_value('renderjs_extra'))
    self.assertEqual(token_id_list,
                     list(self.portal.access_token_module.objectIds()))

  def test_forum_feed_gadget_field_default_is_not_empty(self):
    """WebSection_viewForumFeedProject is a form_view holding a single
    GadgetField; with an empty default, non-editable mode drops it and the
    link page renders blank (same workaround as the quick overview field)."""
    field = self.portal.portal_skins.erp5_web_project \
                .WebSection_viewForumFeedProject.rss_link_gadget
    self.assertNotEqual('', field.get_value('default'))

  def test_forum_feed_rss_url_endpoint_answers_json(self):
    """Same JSON shape as the per-forum endpoint, pointing at the aggregated
    RSS form of the section."""
    result = json.loads(
      self._getForumFeedSection().WebSection_getForumFeedRssAccessUrlAsJSON())
    self.assertIn(
      'forum_feed/WebSection_viewLatestForumPostListAsRSS?', result['rss_url'])

  def test_forum_feed_rss_access_url_for_non_manager_reader(self):
    """Base_getRssAccessUrl is shared with the forum action; a reader's token
    must bind to the aggregated feed url and be read before validate()."""
    section = self._getForumFeedSection()
    token_module = self.portal.access_token_module
    existing_token_id_list = list(token_module.objectIds())
    login_reference = 'forum-feed-reader-login'
    person = self.portal.person_module.newContent(
      portal_type='Person', reference='TESTP-forum-feed-reader')
    person.manage_setLocalRoles(person.getUserId(), ['Auditor'])
    person.newContent(portal_type='Assignment').open()
    person.newContent(portal_type='ERP5 Login',
                      reference=login_reference).validate()
    token_module.manage_addLocalRoles(person.getUserId(), ['Author'])
    self.tic()

    self.loginByUserName(login_reference)
    try:
      result = json.loads(section.WebSection_getForumFeedRssAccessUrlAsJSON())
    finally:
      self.login()

    token, = [x for x in token_module.objectValues()
              if x.getId() not in existing_token_id_list]
    self.assertEqual('validated', token.getValidationState())
    self.assertEqual(
      '%s/WebSection_viewLatestForumPostListAsRSS' % section.absolute_url(),
      token.getUrlString())
    self.assertIn('access_token=%s' % token.getId(), result['rss_url'])
    self.assertIn('access_token_secret=%s' % token.getReference(),
                  result['rss_url'])

  def _createForum(self, title, publish=True):
    forum = self.portal.discussion_forum_module.newContent(
      portal_type='Discussion Forum', title=title)
    if publish:
      forum.publish()
    self.tic()
    return forum

  def _hideFromNonManager(self, forum):
    forum.manage_permission('View', ['Manager'], 0)
    forum.reindexObject()
    self.tic()

  def _createTokenReader(self, login_reference):
    """Non-Manager reader allowed to mint access tokens, as in production."""
    person = self.portal.person_module.newContent(
      portal_type='Person', reference='TESTP-%s' % login_reference)
    person.manage_setLocalRoles(person.getUserId(), ['Auditor'])
    person.newContent(portal_type='Assignment').open()
    person.newContent(portal_type='ERP5 Login',
                      reference=login_reference).validate()
    self.portal.access_token_module.manage_addLocalRoles(
      person.getUserId(), ['Author'])
    self.tic()

  def _getOpmlOutlineList(self):
    """Feed outlines of the OPML export, after checking its OPML 2.0 frame."""
    doc = parseString(
      self._getForumFeedSection().WebSection_viewForumFeedListAsOPML())
    opml = doc.documentElement
    self.assertEqual('opml', opml.tagName)
    self.assertEqual('2.0', opml.getAttribute('version'))
    body, = opml.getElementsByTagName('body')
    wrapper, = [x for x in body.childNodes if x.nodeType == x.ELEMENT_NODE]
    self.assertEqual('Project forums', wrapper.getAttribute('text'))
    return wrapper.getElementsByTagName('outline')

  def test_forum_feed_forum_rss_serves_one_forum(self):
    """The per-forum endpoint of the section renders the forum's own feed:
    channel title and link are the forum's, items are only its posts."""
    forum, thread = self._createForumThreadWithPosts(n_posts=2)
    forum.setTitle('Per-forum feed forum')
    self._createForumThreadWithPosts(n_posts=1)
    doc = parseString(self._getForumFeedSection()
                      .WebSection_viewDiscussionForumPostListAsRSS(
                        forum=forum.getId()))
    channel, = doc.getElementsByTagName('channel')
    self.assertEqual('Per-forum feed forum', getSubnodeContent(channel, 'title'))
    self.assertEqual(forum.absolute_url(), getSubnodeContent(channel, 'link'))
    self.assertEqual(
      sorted(x.getRelativeUrl() for x in thread.objectValues()),
      sorted(getSubnodeContent(x, 'guid')
             for x in doc.getElementsByTagName('item')))

  def test_forum_feed_forum_rss_rejects_anything_but_a_forum_id(self):
    """forum comes from the URL: an unknown id, an object the module would
    acquire, or a catalog wildcard must not serve any feed."""
    forum, _ = self._createForumThreadWithPosts(n_posts=1)
    section = self._getForumFeedSection()
    for value in ('not-a-forum', 'portal_skins', '%', forum.getId() + '%'):
      self.assertRaises(NotFound,
                        section.WebSection_viewDiscussionForumPostListAsRSS,
                        forum=value)

  def test_forum_feed_forum_rss_hides_an_unreadable_forum(self):
    """The forum is looked up with the reader's own security."""
    forum = self._createForum('Hidden per-forum feed forum')
    self._hideFromNonManager(forum)
    self._createTokenReader('forum-rss-hidden-reader')
    self.loginByUserName('forum-rss-hidden-reader')
    try:
      self.assertRaises(NotFound,
                        self._getForumFeedSection()
                          .WebSection_viewDiscussionForumPostListAsRSS,
                        forum=forum.getId())
    finally:
      self.login()

  def test_forum_feed_opml_lists_the_readable_forums(self):
    """One rss outline per forum the reader can read; a forum hidden from
    them or not published is left out."""
    shown = self._createForum('OPML shown forum')
    hidden = self._createForum('OPML hidden forum')
    self._hideFromNonManager(hidden)
    draft = self._createForum('OPML draft forum', publish=False)
    self._createTokenReader('opml-reader')
    self.loginByUserName('opml-reader')
    try:
      outline_list = self._getOpmlOutlineList()
    finally:
      self.login()
    title_list = [x.getAttribute('title') for x in outline_list]
    self.assertNotIn(hidden.getTitle(), title_list)
    self.assertNotIn(draft.getTitle(), title_list)
    outline, = [x for x in outline_list
                if x.getAttribute('title') == shown.getTitle()]
    self.assertEqual(shown.getTitle(), outline.getAttribute('text'))
    self.assertEqual('rss', outline.getAttribute('type'))
    self.assertEqual('RSS', outline.getAttribute('version'))
    self.assertEqual(
      '%s/#/%s' % (self.portal.absolute_url(), shown.getRelativeUrl()),
      outline.getAttribute('htmlUrl'))
    query = parse_qs(urlparse(outline.getAttribute('xmlUrl')).query)
    self.assertEqual([shown.getId()], query['forum'])

  def test_forum_feed_opml_shares_one_access_token(self):
    """The export mints a single token, bound to the per-forum endpoint path:
    the query string is not part of the bound url, so every xmlUrl
    authenticates whatever forum it names."""
    self._createForum('OPML token forum A')
    self._createForum('OPML token forum B')
    token_module = self.portal.access_token_module
    existing_token_id_list = list(token_module.objectIds())
    self._createTokenReader('opml-token-reader')
    self.loginByUserName('opml-token-reader')
    try:
      outline_list = self._getOpmlOutlineList()
    finally:
      self.login()
    token, = [x for x in token_module.objectValues()
              if x.getId() not in existing_token_id_list]
    self.assertEqual(
      '%s/WebSection_viewDiscussionForumPostListAsRSS'
      % self._getForumFeedSection().absolute_url(),
      token.getUrlString())
    self.assertTrue(len(outline_list) >= 2)
    for outline in outline_list:
      xml_url = outline.getAttribute('xmlUrl')
      self.assertTrue(xml_url.startswith(token.getUrlString() + '?'))
      query = parse_qs(urlparse(xml_url).query)
      self.assertEqual([token.getId()], query['access_token'])
      self.assertEqual([token.getReference()], query['access_token_secret'])

  def test_forum_feed_opml_escapes_forum_titles(self):
    """Titles and urls are attribute values: XML metacharacters in a forum
    title must come back intact instead of breaking the file."""
    forum = self._createForum('R&D <forum> "quoted"')
    self.assertIn(forum.getTitle(),
                  [x.getAttribute('text') for x in self._getOpmlOutlineList()])

  def test_forum_feed_opml_is_served_as_a_download(self):
    self._getForumFeedSection().WebSection_viewForumFeedListAsOPML()
    response = self.portal.REQUEST.RESPONSE
    self.assertEqual('text/x-opml; charset=utf-8',
                     response.getHeader('Content-Type'))
    self.assertEqual('attachment; filename=project-forums.opml',
                     response.getHeader('Content-Disposition'))

  def test_forum_view_offers_the_opml_export(self):
    """The export is a download link drawn by the all-forums RSS gadget, only
    on the forum page: the field hands the gadget the OPML url, and rendering
    it creates no token."""
    forum = self._createForum('OPML link forum')
    form = self.portal.portal_skins.erp5_web_project \
               .DiscussionForum_viewThreadProject
    self.assertEqual(['rss_link_gadget'],
                     [x.getId() for x in form.get_fields_in_group('left')])
    token_id_list = list(self.portal.access_token_module.objectIds())
    field = forum.DiscussionForum_viewThreadProject.rss_link_gadget
    self.assertIn(
      ('opml_url', '%s/WebSection_viewForumFeedListAsOPML'
                   % self._getForumFeedSection().absolute_url()),
      field.get_value('renderjs_extra'))
    self.assertEqual(token_id_list,
                     list(self.portal.access_token_module.objectIds()))
    section_field = self._getForumFeedSection() \
                        .WebSection_viewForumFeedProject.rss_link_gadget
    self.assertNotIn('opml_url',
                     dict(section_field.get_value('renderjs_extra')))

  def test_bug_line_without_content_shows_its_title(self):
    """Confirming a bug without comment adds an empty text/plain Bug Line;
    the Bug messages reader must show its title instead of a blank post."""
    bug = self.portal.bug_module.newContent(portal_type='Bug',
                                            reference='content-or-title')
    bug.confirm()
    line, = bug.contentValues(portal_type='Bug Line')
    self.assertEqual('', line.getTextContent(''))
    self.assertEqual('Bug content-or-title was Open', line.getTitle())
    self.assertEqual(line.getTitle(), line.BugLine_getContentOrTitle())

  def _getNewsSection(self):
    return self.portal.web_site_module.project_management.news

  def _createBugWithSentAndDraftLine(self):
    bug = self.portal.bug_module.newContent(portal_type='Bug', title='news bug')
    sent_line = bug.newContent(portal_type='Bug Line', title='sent')
    sent_line.start()
    draft_line = bug.newContent(portal_type='Bug Line', title='draft')
    self.tic()
    return bug, sent_line, draft_line

  def test_news_list_has_forum_posts_and_sent_bug_lines_newest_first(self):
    """News rows: forum posts and sent bug messages, newest first, each titled
    by its thread or bug; draft bug messages are left out."""
    _, thread = self._createForumThreadWithPosts(n_posts=1)
    post, = thread.contentValues(portal_type='Discussion Post')
    _, sent_line, draft_line = self._createBugWithSentAndDraftLine()
    row_list = self._getNewsSection().WebSection_getNewsList()
    self.assertEqual(
      [('[Bug] news bug', sent_line.getRelativeUrl()),
       ('[Forum] %s' % thread.getTitle(), post.getRelativeUrl())],
      [(x.title, x.guid) for x in row_list[:2]])
    self.assertNotIn(draft_line.getRelativeUrl(), [x.guid for x in row_list])

  def test_news_post_link_opens_the_post_position(self):
    """A forum post opens its thread at the page of the post, the same link
    as the forum feed."""
    _, thread = self._createForumThreadWithPosts(n_posts=1)
    post, = thread.contentValues(portal_type='Discussion Post')
    row, = [x for x in self._getNewsSection().WebSection_getNewsList()
            if x.guid == post.getRelativeUrl()]
    self.assertEqual(post.DiscussionPost_getRSSItemUrl(), row.link)
    self.assertIn('n.jio_key=%s&' % thread.getRelativeUrl(), row.link)

  def test_news_bug_line_link_opens_the_last_page_of_its_bug(self):
    """A bug message opens its bug on the last page of the messages reader:
    last_post is the number of bug lines, drafts included, like post_count."""
    bug, sent_line, _ = self._createBugWithSentAndDraftLine()
    row, = [x for x in self._getNewsSection().WebSection_getNewsList()
            if x.guid == sent_line.getRelativeUrl()]
    self.assertIn('#!push_history_stored_state', row.link)
    self.assertIn('p.jio_key=bug_module&', row.link)
    self.assertIn('n.jio_key=%s&' % bug.getRelativeUrl(), row.link)
    self.assertTrue(row.link.endswith('n.last_post=2'), row.link)

  def test_news_rss_feed_renders_the_news_rows(self):
    """The RSS form renders each row as an item; the reader groups items by
    the n.jio_key of their link."""
    _, thread = self._createForumThreadWithPosts(n_posts=1)
    bug, sent_line, _ = self._createBugWithSentAndDraftLine()
    doc = parseString(self._getNewsSection().WebSection_viewNewsListAsRSS())
    item_list = doc.getElementsByTagName('item')
    self.assertEqual(['[Bug] news bug', '[Forum] %s' % thread.getTitle()],
                     [getSubnodeContent(x, 'title') for x in item_list])
    self.assertIn('n.jio_key=%s&' % bug.getRelativeUrl(),
                  getSubnodeContent(item_list[0], 'link'))
    self.assertEqual(sent_line.getRelativeUrl(),
                     getSubnodeContent(item_list[0], 'guid'))

  def test_news_view_is_wired_to_the_news_section(self):
    """The News view names the news section twice: by jio_key for the RSS
    link gadget (hateoas call) and by path under the web site for the reader.
    A rename on either side empties the News view with no server-side error."""
    section = self._getNewsSection()
    self.assertEqual('Web Section', section.getPortalType())
    form = self.portal.web_site_module.project_management \
                .WebSite_viewNewsProject
    self.assertEqual('gadget_project_rss_link.html',
                     form.rss_link_gadget.get_value('gadget_url'))
    self.assertEqual(
      [('jio_key', section.getRelativeUrl()),
       ('url_script', 'WebSection_getNewsRssAccessUrlAsJSON'),
       ('generate_label', 'News RSS feed')],
      form.rss_link_gadget.get_value('renderjs_extra'))
    self.assertEqual('gadget_project_news_reader.html',
                     form.news_reader_gadget.get_value('gadget_url'))
    self.assertEqual(
      [('feed_url',
        './%s/WebSection_viewNewsListAsRSS?portal_skin=RSS' % section.getId())],
      form.news_reader_gadget.get_value('renderjs_extra'))

  def test_projects_view_shows_the_project_cards(self):
    field = self.portal.portal_skins.erp5_web_project \
                .WebSite_viewProjectListProject.project_list_gadget
    self.assertEqual('gadget_erp5_page_project_front_page.html',
                     field.get_value('gadget_url'))

  def test_home_view_gadget_field_default_is_not_empty(self):
    """Both home views are form_views of GadgetFields only: with an empty
    default, non-editable mode drops the fields and the view renders blank."""
    skin = self.portal.portal_skins.erp5_web_project
    for field in (skin.WebSite_viewProjectListProject.project_list_gadget,
                  skin.WebSite_viewNewsProject.rss_link_gadget,
                  skin.WebSite_viewNewsProject.news_reader_gadget):
      self.assertNotEqual('', field.get_value('default'), field.getId())

  def test_home_views_are_project_views_of_the_app_web_site_only(self):
    """The views are project_view actions, so erp5js (object_view) never shows
    them, and their condition keeps them off every other web site."""
    def getActionIdDict(web_site):
      action_dict = self.portal.portal_actions.listFilteredActionsFor(web_site)
      return dict((category, [x['id'] for x in action_dict.get(category, [])])
                  for category in ('project_view', 'object_view'))

    action_id_dict = getActionIdDict(
      self.portal.web_site_module.project_management)
    self.assertEqual(sorted(['project_view_project_list', 'project_view_news']),
                     sorted(action_id_dict['project_view']))
    self.assertNotIn('project_view_project_list', action_id_dict['object_view'])
    self.assertNotIn('project_view_news', action_id_dict['object_view'])
    other_web_site = self.portal.web_site_module.newContent(
      portal_type='Web Site')
    self.assertEqual([], getActionIdDict(other_web_site)['project_view'])

  def test_home_opens_the_access_page_views(self):
    """The front page controller opens the access page, which finds each view
    by its action id on the app web site: a rename on either side leaves the
    home blank with no server-side error."""
    web_site = self.portal.web_site_module.project_management
    controller_js = web_site.getDocumentValue(
      'gadget_erp5_page_project_controller.js').getTextContent()
    self.assertIn("'page': 'project_access'", controller_js)
    access_js = web_site.getDocumentValue(
      'gadget_erp5_page_project_access.js').getTextContent()
    self.assertIn('"%s"' % web_site.getRelativeUrl(), access_js)
    action_id_list = [
      action.getReference() for action in
      self.portal.portal_types['Web Site'].getActionInformationList()]
    for action_id in ('project_view_project_list', 'project_view_news'):
      self.assertIn('"%s"' % action_id, access_js)
      self.assertIn(action_id, action_id_list)

  def test_access_page_is_served_and_precached(self):
    web_site = self.portal.web_site_module.project_management
    url_list = self.portal.WebSection_getWebProjectPrecacheManifestList()
    for reference in ('gadget_erp5_page_project_access.html',
                      'gadget_erp5_page_project_access.js'):
      self.assertNotEqual(None, web_site.getDocumentValue(reference), reference)
      self.assertIn(reference, url_list)

  def test_news_rss_url_endpoint_answers_json(self):
    result = json.loads(
      self._getNewsSection().WebSection_getNewsRssAccessUrlAsJSON())
    self.assertIn('news/WebSection_viewNewsListAsRSS?', result['rss_url'])

  def test_news_reader_gadget_is_served_and_precached(self):
    web_site = self.portal.web_site_module.project_management
    url_list = self.portal.WebSection_getWebProjectPrecacheManifestList()
    for reference in ('gadget_project_news_reader.html',
                      'gadget_project_news_reader.js'):
      self.assertNotEqual(None, web_site.getDocumentValue(reference), reference)
      self.assertIn(reference, url_list)

  def test_bug_line_title_fallback_is_html_escaped(self):
    bug = self.portal.bug_module.newContent(portal_type='Bug')
    line = bug.newContent(portal_type='Bug Line', title='a <b> c')
    self.assertEqual('a &lt;b&gt; c', line.BugLine_getContentOrTitle())

  def test_bug_line_with_content_shows_its_content(self):
    bug = self.portal.bug_module.newContent(portal_type='Bug')
    line = bug.newContent(portal_type='Bug Line', title='Line title',
                          text_content='<p>Line body</p>',
                          content_type='text/html')
    result = line.BugLine_getContentOrTitle()
    self.assertIn('Line body', result)
    self.assertNotIn('Line title', result)

  def test_bug_messages_reader_uses_content_or_title_column(self):
    field = self.portal.portal_skins.erp5_web_project \
                .Bug_viewProject.my_messages
    self.assertIn('("content_column", "BugLine_getContentOrTitle")',
                  field.get_tales('renderjs_extra')._text)

  def test_bug_messages_reader_gets_the_line_count(self):
    bug = self.portal.bug_module.newContent(portal_type='Bug')
    bug.newContent(portal_type='Bug Line')
    bug.newContent(portal_type='Bug Line')
    self.tic()
    renderjs_extra = dict(bug.Bug_viewProject.my_messages.get_value('renderjs_extra'))
    self.assertEqual(2, renderjs_extra['post_count'])

  def test_bug_line_without_source_shows_a_blank_source(self):
    """A workflow Bug Line has no source: the thread reader draws '?' for an
    empty source title, and a blank avatar for a non-breaking space."""
    bug = self.portal.bug_module.newContent(portal_type='Bug')
    bug.confirm()
    line, = bug.contentValues(portal_type='Bug Line')
    self.assertEqual(None, line.getSourceValue())
    self.assertEqual(u'\xa0', line.BugLine_getSourceTitleOrBlank())

  def test_bug_line_with_source_shows_its_source_title(self):
    person = self.portal.person_module.newContent(
      portal_type='Person', first_name='Jane', last_name='Doe')
    bug = self.portal.bug_module.newContent(portal_type='Bug')
    line = bug.newContent(portal_type='Bug Line', source_value=person)
    self.assertEqual('Jane Doe', line.BugLine_getSourceTitleOrBlank())

  def test_bug_messages_reader_uses_source_title_or_blank_column(self):
    field = self.portal.portal_skins.erp5_web_project \
                .Bug_viewProject.my_messages
    self.assertIn('("source_column", "BugLine_getSourceTitleOrBlank")',
                  field.get_tales('renderjs_extra')._text)

  def test_bug_view_validates_on_save(self):
    bug = self.portal.bug_module.newContent(portal_type='Bug', title='Saved')
    self.portal.REQUEST.other.update(dict(
      field_my_title='Saved',
      field_my_description='edited',
      field_my_source_project_title='',
      field_my_source_title='',
      field_my_source_decision_title='',
      field_my_bug_severity='',
      field_my_bug_priority='',
      default_field_my_tested='0',
    ))
    bug.Bug_viewProject.validate_all_to_request(self.portal.REQUEST)
    self.assertEqual('edited', self.portal.REQUEST.get('my_description'))

  def _makeUpload(self, path_list, content_type):
    file_upload = FileUpload(os.path.join(
      os.path.dirname(Products.ERP5.tests.__file__), 'test_data', *path_list))
    file_upload.headers['Content-Type'] = content_type
    return file_upload

  def test_add_file_puts_image_in_default_bug_line(self):
    bug = self.portal.bug_module.newContent(portal_type='Bug')
    bug.Bug_addFileProject(
      file=self._makeUpload(['images', 'erp5_logo_small.png'], 'image/png'),
      description='Screenshot')
    line = bug.default_bug_line
    document, = line.contentValues()
    self.assertEqual('Image', document.getPortalType())
    self.assertEqual('erp5_logo_small.png', document.getTitle())
    self.assertEqual('Screenshot', document.getDescription())

  def test_add_file_reuses_default_bug_line_and_stores_non_image_as_file(self):
    bug = self.portal.bug_module.newContent(portal_type='Bug')
    bug.Bug_addFileProject(
      file=self._makeUpload(['images', 'erp5_logo_small.png'], 'image/png'))
    bug.Bug_addFileProject(
      file=self._makeUpload(['TEST-en-002.txt'], 'text/plain'))
    line, = bug.contentValues(portal_type='Bug Line')
    self.assertEqual(['File', 'Image'],
                     sorted(x.getPortalType() for x in line.contentValues()))

  def test_add_file_redirects_to_new_bug_line_then_to_bug(self):
    """The bug messages list bug lines from the catalog, so the first upload,
    which creates the line, lands on that line; later ones go back to the bug."""
    bug = self.portal.bug_module.newContent(portal_type='Bug')
    redirect_url = bug.Bug_addFileProject(
      file=self._makeUpload(['images', 'erp5_logo_small.png'], 'image/png'))
    self.assertTrue(redirect_url.startswith(
      '%s/view' % bug.default_bug_line.absolute_url()), redirect_url)
    redirect_url = bug.Bug_addFileProject(
      file=self._makeUpload(['TEST-en-002.txt'], 'text/plain'))
    self.assertTrue(redirect_url.startswith(
      '%s/view' % bug.absolute_url()), redirect_url)

  def test_add_file_without_file_raises(self):
    bug = self.portal.bug_module.newContent(portal_type='Bug')
    self.assertRaises(ValueError, bug.Bug_addFileProject, file=None)
    self.assertEqual([], bug.contentValues(portal_type='Bug Line'))

  def test_bug_line_attachment_list_lists_files_and_images(self):
    bug = self.portal.bug_module.newContent(portal_type='Bug')
    bug.Bug_addFileProject(
      file=self._makeUpload(['images', 'erp5_logo_small.png'], 'image/png'))
    line = bug.default_bug_line
    image, = line.contentValues()
    self.assertEqual([{'title': 'erp5_logo_small.png',
                       'url': image.File_getDownloadUrl(),
                       'relative_url': image.getRelativeUrl(),
                       'content_type': 'Image'}],
                     line.BugLine_getAttachmentList())

  def test_bug_line_content_shows_its_images_inline(self):
    bug = self.portal.bug_module.newContent(portal_type='Bug')
    bug.Bug_addFileProject(
      file=self._makeUpload(['images', 'erp5_logo_small.png'], 'image/png'))
    line = bug.default_bug_line
    image, = line.contentValues()
    image.setTitle('a "b" <c>')
    self.assertIn('<p><img src="%s" alt="a &quot;b&quot; &lt;c&gt;"></p>'
                  % image.File_getDownloadUrl(),
                  line.BugLine_getContentOrTitle())

  def test_bug_line_content_does_not_inline_files(self):
    bug = self.portal.bug_module.newContent(portal_type='Bug')
    bug.Bug_addFileProject(
      file=self._makeUpload(['TEST-en-002.txt'], 'text/plain'))
    self.assertNotIn('<img', bug.default_bug_line.BugLine_getContentOrTitle())

  def test_bug_messages_reader_uses_attachment_column(self):
    field = self.portal.portal_skins.erp5_web_project \
                .Bug_viewProject.my_messages
    self.assertIn('("attachment_column", "BugLine_getAttachmentList")',
                  field.get_tales('renderjs_extra')._text)

  def test_thread_readers_link_each_post(self):
    """Bug messages and forum thread posts link each line to its post page."""
    bug_field = self.portal.portal_skins.erp5_web_project \
                    .Bug_viewProject.my_messages
    self.assertIn('("post_link", True)',
                  bug_field.get_tales('renderjs_extra')._text)
    post_field = self.portal.portal_skins.erp5_discussion \
                     .DiscussionThread_viewPostList.my_posts
    self.assertIn('("post_link", True)',
                  post_field.get_tales('renderjs_extra')._text)

  def test_thread_view_shows_its_title_as_the_posts_label(self):
    """The thread title is the label of the posts, shown as text above them."""
    _, thread = self._createForumThreadWithPosts(n_posts=1)
    form = thread.DiscussionThread_viewPostList
    self.assertEqual(['my_posts'],
                     [field.getId() for field in form.get_fields_in_group('center')])
    self.assertEqual('rss-feed-thread', form.my_posts.get_value('title'))

  def test_thread_app_view_links_to_its_forum(self):
    """A thread opened from a direct link has no history: its view links to the
    forum above the posts."""
    action, = [x for x in self.portal.portal_types['Discussion Thread']
                                   .getActionInformationList()
               if x.getReference() == 'project_view']
    self.assertIn('DiscussionThread_viewProject', action.getActionText())
    forum, thread = self._createForumThreadWithPosts(n_posts=1)
    forum.setTitle('Linked Forum')
    form = thread.DiscussionThread_viewProject
    self.assertEqual(['forum_link'],
                     [field.getId() for field in form.get_fields_in_group('left')])
    self.assertEqual(['my_posts'],
                     [field.getId() for field in form.get_fields_in_group('center')])
    self.assertEqual('rss-feed-thread', form.my_posts.get_value('title'))
    self.assertNotEqual('', form.my_posts.get_value('default'))
    self.assertEqual('Linked Forum', form.forum_link.get_value('default'))
    self.assertEqual(
      '#!push_history_stored_state?n.jio_key=%s&n.page=form&n.view=view'
      % forum.getRelativeUrl(),
      form.forum_link.get_value('href'))

  def test_thread_app_view_without_forum_has_no_forum_link(self):
    """An empty default hides the field in the non-editable view."""
    thread = self.portal.discussion_thread_module.newContent(
      portal_type='Discussion Thread', title='orphan-thread')
    self.tic()
    self.assertEqual(
      '', thread.DiscussionThread_viewProject.forum_link.get_value('default'))

  def test_bug_module_list_filter_offers_project_once(self):
    """The search panel lists search columns then domains: a source_project
    domain titled "Project" would show next to the "Project" column."""
    listbox = self.portal.portal_skins.erp5_web_project \
                  .BugModule_viewProject.listbox
    title_list = ([x[1] for x in listbox.get_value('search_columns')] +
                  [x[1] for x in listbox.get_value('domain_root_list')])
    self.assertEqual(1, title_list.count('Project'))

  def test_bug_line_app_view_lists_attachments_above_its_text(self):
    """The forge BugLine_view has no attachments. The app view lists them above
    the text with objectValues: the line a first upload lands on is not indexed."""
    action, = [x for x in self.portal.portal_types['Bug Line']
                                   .getActionInformationList()
               if x.getReference() == 'project_view']
    self.assertIn('BugLine_viewProject', action.getActionText())
    form = self.portal.portal_skins.erp5_web_project.BugLine_viewProject
    self.assertEqual(['listbox', 'my_text_content'],
                     [field.getId() for field in form.get_fields_in_group('bottom')])
    self.assertEqual('objectValues',
                     form.listbox.get_value('list_method').getMethodName())
    self.assertEqual(['File', 'Image'],
                     [x[0] for x in form.listbox.get_value('portal_types')])

  def test_post_app_view_lists_its_viewable_attachments_above_its_text(self):
    """The posts reader shows the attachments of a post (its successors); its
    page lists them too, without the ones the user cannot view."""
    action, = [x for x in self.portal.portal_types['Discussion Post']
                                   .getActionInformationList()
               if x.getReference() == 'project_view']
    self.assertIn('DiscussionPost_viewProject', action.getActionText())
    _, thread = self._createForumThreadWithPosts(n_posts=1)
    post, = thread.contentValues(portal_type='Discussion Post')
    shown, hidden = [
      self.portal.document_module.newContent(portal_type='File', title=title)
      for title in ('shown', 'hidden')]
    hidden.manage_permission('View', [], 0)
    post.setSuccessorValueList([shown, hidden])
    self.assertEqual([shown], post.DiscussionPost_getAttachmentValueList())
    form = self.portal.portal_skins.erp5_web_project.DiscussionPost_viewProject
    self.assertEqual(['listbox', 'my_text_content'],
                     [field.getId() for field in form.get_fields_in_group('bottom')])
    self.assertEqual('DiscussionPost_getAttachmentValueList',
                     form.listbox.get_value('list_method').getMethodName())

  def test_project_jio_actions_are_registered(self):
    """App-only dialogs live in the project_jio_action category, which only
    Base_filterProjectActions reads: object_jio_action would also show them in
    the classic and generic RenderJS UIs."""
    portal_types = self.portal.portal_types
    add_file, = [action for action in portal_types.Bug.getActionInformationList()
                 if action.getReference() == 'add_file_project']
    self.assertEqual('project_jio_action', add_file.getActionType())
    self.assertEqual(['View'], add_file.getActionPermissionList())
    send_bug_line, = [action for action in portal_types.Bug.getActionInformationList()
                      if action.getReference() == 'send_bug_line_project']
    self.assertEqual('project_jio_action', send_bug_line.getActionType())
    self.assertEqual(['View'], send_bug_line.getActionPermissionList())
    new_bug, = [action for action in portal_types.Project.getActionInformationList()
                if action.getReference() == 'project_new_bug']
    self.assertEqual('project_jio_action', new_bug.getActionType())

  def test_new_bug_from_project_has_a_start_date(self):
    """nexedi-erp5 requires a start date to assign or resolve a bug, so the
    creating script sets it."""
    project = self.portal.project_module.newContent(portal_type='Project')
    existing_bug_id_list = list(self.portal.bug_module.objectIds())
    project.Project_newBug(title='Bug with a start date')
    bug, = [x for x in self.portal.bug_module.objectValues()
            if x.getId() not in existing_bug_id_list]
    self.assertNotEqual(None, bug.getStartDate())
    self.assertEqual(project, bug.getSourceProjectValue())
    self.assertEqual('draft', bug.getSimulationState())

  def test_bug_view_shows_the_supervisor(self):
    form = self.portal.portal_skins.erp5_web_project.Bug_viewProject
    self.assertIn('my_source_decision_title',
                  [field.getId() for field in form.get_fields()])

  def test_bug_view_shows_the_type(self):
    field = self.portal.portal_skins.erp5_web_project.Bug_viewProject.my_resource
    self.assertEqual('Type', field.get_value('title'))

  def test_bug_view_stores_unticked_tested(self):
    """nexedi-erp5 requires tested to be stored to resolve an assigned bug."""
    bug = self.portal.bug_module.newContent(portal_type='Bug')
    self.assertFalse(bug.hasProperty('tested'))
    field = bug.Bug_viewProject.my_tested
    self.assertEqual('Tested?', field.get_value('title'))
    self.portal.REQUEST.other['default_field_my_tested'] = '0'
    bug.edit(tested=field.validate(self.portal.REQUEST))
    self.assertTrue(bug.hasProperty('tested'))

  def test_new_bug_from_project_gets_its_type(self):
    bug_type = self.portal.portal_categories.bug_type
    if bug_type.get('test_type') is None:
      bug_type.newContent(portal_type='Category', id='test_type')
    self.portal.portal_caches.clearAllCache()
    form =self.portal.portal_skins.erp5_web_project.Project_viewNewBugDialog
    self.assertIn('your_resource', [field.getId() for field in form.get_fields()])
    project = self.portal.project_module.newContent(portal_type='Project')
    self.assertIn('bug_type/test_type', [
      item[1] for item in project.Project_viewNewBugDialog.your_resource.get_value('items')])
    existing_bug_id_list = list(self.portal.bug_module.objectIds())
    project.Project_newBug(title='Bug with a type', resource='bug_type/test_type')
    bug, = [x for x in self.portal.bug_module.objectValues()
            if x.getId() not in existing_bug_id_list]
    self.assertEqual('bug_type/test_type', bug.getResource())

  def test_bug_actions_follow_the_add_permission_on_the_bug(self):
    """A project_jio_action permission is checked on the portal, not on the bug:
    the actions check Add portal content on the bug in their condition, so a
    project member (not Manager) sees them, and a reader does not."""
    bug = self.portal.bug_module.newContent(portal_type='Bug',
                                            title='Add file visibility')
    login_reference_by_role = {}
    for role in ('Assignee', 'Auditor'):
      login_reference = 'add-file-%s-login' % role.lower()
      person = self.portal.person_module.newContent(
        portal_type='Person', reference='TESTP-add-file-%s' % role.lower())
      person.newContent(portal_type='Assignment').open()
      person.newContent(portal_type='ERP5 Login',
                        reference=login_reference).validate()
      bug.manage_setLocalRoles(person.getUserId(), [role])
      login_reference_by_role[role] = login_reference
    self.tic()

    def getActionIdList(role):
      self.loginByUserName(login_reference_by_role[role])
      try:
        action_dict = self.portal.portal_actions.listFilteredActionsFor(bug)
      finally:
        self.login()
      return [x['id'] for x in action_dict.get('project_jio_action', [])]

    for action_id in ('add_file_project', 'send_bug_line_project'):
      self.assertIn(action_id, getActionIdList('Assignee'))
      self.assertNotIn(action_id, getActionIdList('Auditor'))

  def test_add_file_dialog_posts_the_upload_to_its_script(self):
    form = self.portal.portal_skins.erp5_web_project.Bug_viewAddFileProjectDialog
    self.assertEqual('Bug_addFileProject', form.action)
    self.assertEqual('multipart/form-data', form.enctype)
    self.assertEqual(['your_file', 'your_description'],
                     [field.getId() for field in form.get_fields()])
    self.assertFalse(form.your_description.get_value('required'))

  def test_send_bug_line_dialog_posts_to_its_script(self):
    form = self.portal.portal_skins.erp5_web_project.Bug_viewSendBugLineProjectDialog
    self.assertEqual('Bug_sendBugLineProject', form.action)
    self.assertEqual(['your_title', 'your_text_content'],
                     [field.getId() for field in form.get_fields()])

  def test_send_bug_line_redirects_to_the_new_bug_line(self):
    """The bug messages list bug lines from the catalog, so sending a line
    lands on that line."""
    bug = self.portal.bug_module.newContent(portal_type='Bug')
    redirect_url = bug.Bug_sendBugLineProject(title='Sent title',
                                              text_content='Sent body')
    bug_line, = bug.contentValues(portal_type='Bug Line')
    self.assertEqual('Sent body', bug_line.getTextContent())
    self.assertEqual('delivered', bug_line.getSimulationState())
    self.assertTrue(redirect_url.startswith(
      '%s/view' % bug_line.absolute_url()), redirect_url)

  def test_bug_workflow_dialog_posts_to_its_script(self):
    form = self.portal.portal_skins.erp5_web_project.Bug_viewWorkflowActionProjectDialog
    self.assertEqual('Bug_statusModifyProject', form.action)
    self.assertEqual(['your_comment', 'your_workflow_action', 'your_send_event'],
                     [field.getId() for field in form.get_fields()])

  def test_bug_transition_redirects_to_the_new_bug_line(self):
    """The bug messages list bug lines from the catalog, so a transition from
    the app dialog lands on the bug line it creates."""
    bug = self.portal.bug_module.newContent(portal_type='Bug')
    request = self.portal.REQUEST
    request.set('field_your_comment', 'Transition comment')
    request.set('field_your_workflow_action', 'confirm_action')
    redirect_url = bug.Bug_statusModifyProject(
      form_id='Bug_viewProject',
      dialog_id='Bug_viewWorkflowActionProjectDialog')
    self.assertEqual('confirmed', bug.getSimulationState())
    bug_line, = bug.contentValues(portal_type='Bug Line')
    self.assertEqual('Transition comment', bug_line.getTextContent())
    self.assertTrue(redirect_url.startswith(
      '%s/view' % bug_line.absolute_url()), redirect_url)

  def test_filter_project_actions_opens_bug_transitions_in_the_app_dialog(self):
    bug_url = self.portal.bug_module.newContent(portal_type='Bug').absolute_url()
    other_url = '%s/Base_viewWorkflowActionDialog?workflow_action=other' % bug_url
    result = self.portal.Base_filterProjectActions(actions={'workflow': [
      {'id': 'confirm_action',
       'url': '%s/Bug_viewWorkflowActionDialog?workflow_action=confirm_action' % bug_url},
      {'id': 'other', 'url': other_url}]})
    self.assertEqual(
      ['%s/Bug_viewWorkflowActionProjectDialog?workflow_action=confirm_action' % bug_url,
       other_url],
      [action['url'] for action in result['workflow']])

  def test_filter_project_actions_opens_real_bug_transitions_in_the_app_dialog(self):
    """Workflow actions are ActionInfo objects, not dicts: the filter rewrites
    them from restricted Python."""
    bug = self.portal.bug_module.newContent(portal_type='Bug')
    result = self.portal.Base_filterProjectActions(
      actions=self.portal.portal_actions.listFilteredActionsFor(bug))
    self.assertIn(
      '%s/Bug_viewWorkflowActionProjectDialog?workflow_action=confirm_action'
      % bug.absolute_url(),
      [action['url'] for action in result['workflow']])

  def test_filter_project_actions_replaces_forge_send_bug_line(self):
    other_action = {'id': 'other'}
    result = self.portal.Base_filterProjectActions(actions={
      'object_jio_fast_input': [{'id': 'bug_line_send'}, other_action]})
    self.assertEqual([other_action], result['object_jio_fast_input'])

  def test_filter_project_actions_merges_project_jio_action(self):
    """project_jio_action is merged into object_jio_action whatever the dict
    order, and the forge new_file action is replaced by the app dialog."""
    add_file_action = {'id': 'add_file_project'}
    edit_action = {'id': 'edit'}
    for category_name_list in (('project_jio_action', 'object_jio_action'),
                               ('object_jio_action', 'project_jio_action')):
      actions = OrderedDict()
      for category_name in category_name_list:
        if category_name == 'project_jio_action':
          actions[category_name] = [add_file_action]
        else:
          actions[category_name] = [edit_action, {'id': 'new_file'}]
      result = self.portal.Base_filterProjectActions(actions=actions)
      self.assertEqual(sorted([add_file_action, edit_action],
                              key=lambda x: x['id']),
                       sorted(result['object_jio_action'],
                              key=lambda x: x['id']))
      self.assertNotIn('project_jio_action', result)

  def test_filter_project_actions_drops_workflow_on_discussion_documents(self):
    """The app hides the publication transitions of forums and threads; the
    document is the one HAL renders, read from relative_url in the request."""
    for portal_type in ('Discussion Forum', 'Discussion Thread'):
      document = self.portal.getDefaultModule(portal_type).newContent(
        portal_type=portal_type)
      self.portal.REQUEST.form['relative_url'] = document.getRelativeUrl()
      actions = {'workflow': [{
        'id': 'release_action',
        'url': '%s/Base_viewWorkflowActionDialog?workflow_action=release_action'
               % document.absolute_url()}]}
      result = self.portal.Base_filterProjectActions(actions=actions)
      self.assertNotIn('workflow', result, portal_type)

  def test_filter_project_actions_keeps_workflow_on_other_documents(self):
    bug = self.portal.bug_module.newContent(portal_type='Bug')
    self.portal.REQUEST.form['relative_url'] = bug.getRelativeUrl()
    workflow_action_list = [{
      'id': 'delete_action',
      'url': '%s/Base_viewWorkflowActionDialog?workflow_action=delete_action'
             % bug.absolute_url()}]
    result = self.portal.Base_filterProjectActions(
      actions={'workflow': workflow_action_list})
    self.assertEqual(workflow_action_list, result['workflow'])

  def test_filter_project_actions_drops_clone_on_discussion_documents(self):
    """Forums, threads and posts cannot be cloned from the app."""
    thread = self.portal.discussion_thread_module.newContent(
      portal_type='Discussion Thread')
    for document in (
        self.portal.discussion_forum_module.newContent(
          portal_type='Discussion Forum'),
        thread,
        thread.newContent(portal_type='Discussion Post')):
      self.portal.REQUEST.form['relative_url'] = document.getRelativeUrl()
      actions = {'object_clone_action': [{'id': 'clone_document'}]}
      result = self.portal.Base_filterProjectActions(actions=actions)
      self.assertNotIn('object_clone_action', result, document.getPortalType())

  def test_filter_project_actions_keeps_clone_on_bugs(self):
    bug = self.portal.bug_module.newContent(portal_type='Bug')
    self.portal.REQUEST.form['relative_url'] = bug.getRelativeUrl()
    clone_action_list = [{'id': 'clone_document'}]
    result = self.portal.Base_filterProjectActions(
      actions={'object_clone_action': clone_action_list})
    self.assertEqual(clone_action_list, result['object_clone_action'])

  def test_filter_project_actions_drops_add_on_bug_module(self):
    """Bugs are created from a project page only, so they always have a project."""
    self.portal.REQUEST.form['relative_url'] = self.portal.bug_module.getRelativeUrl()
    actions = {'object_new_content_action': [{'id': 'create_a_document'}]}
    result = self.portal.Base_filterProjectActions(actions=actions)
    self.assertNotIn('object_new_content_action', result)

  def test_filter_project_actions_keeps_add_on_other_modules(self):
    self.portal.REQUEST.form['relative_url'] = self.portal.project_module.getRelativeUrl()
    add_action_list = [{'id': 'create_a_document'}]
    result = self.portal.Base_filterProjectActions(
      actions={'object_new_content_action': add_action_list})
    self.assertEqual(add_action_list, result['object_new_content_action'])

  def test_filter_project_actions_keeps_workflow_without_relative_url(self):
    self.assertNotIn('relative_url', self.portal.REQUEST.form)
    workflow_action_list = [{
      'id': 'release_action',
      'url': '%s/Base_viewWorkflowActionDialog?workflow_action=release_action'
             % self.portal.absolute_url()}]
    result = self.portal.Base_filterProjectActions(
      actions={'workflow': workflow_action_list})
    self.assertEqual(workflow_action_list, result['workflow'])

  def _createTestResult(self, project, title, publish=True, **kw):
    test_result = self.portal.test_result_module.newContent(
      portal_type='Test Result', title=title, source_project_value=project)
    line = test_result.newContent(portal_type='Test Result Line')
    line.start()
    line.stop(test_count=5, **kw)
    test_result.start()
    test_result.stop()
    if publish:
      test_result.publishStopped()

  def test_project_test_status_counts_last_published_result_of_each_suite(self):
    project = self.portal.project_module.newContent(portal_type='Project')
    project.validate()
    self._createTestResult(project, 'Fixed.UnitTest-Master', failure_count=1)
    self._createTestResult(project, 'Error.UnitTest-Master', error_count=1)
    # creation dates are indexed with a precision of one second
    time.sleep(2)
    self._createTestResult(project, 'Fixed.UnitTest-Master')
    self._createTestResult(project, 'Dev.UnitTest-Branch', publish=False,
                           failure_count=1)
    self.tic()
    self.assertEqual(
      {'total': 2, 'failed': 1},
      json.loads(self.portal.ERP5Site_getProjectTestStatusData())[
        project.getRelativeUrl()])

def test_suite():
  suite = unittest.TestSuite()
  suite.addTest(
    unittest.defaultTestLoader.loadTestsFromTestCase(TestWebProjectForumRSS))
  return suite
