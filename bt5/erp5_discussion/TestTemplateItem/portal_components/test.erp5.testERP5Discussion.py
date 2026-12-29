# -*- coding: utf-8 -*-
##############################################################################
#
# Copyright (c) 2010 Nexedi SA and Contributors.
# All Rights Reserved.
#          Romain Courteaud <romain@nexedi.com>
#          Fabien MORIN <fabien@nexedi.com>
#
# WARNING: This program as such is intended to be used by professional
# programmers who take the whole responsability of assessing all potential
# consequences resulting from its eventual inadequacies and bugs
# End users who are looking for a ready-to-use solution with commercial
# garantees and support are strongly adviced to contract a Free Software
# Service Company
#
# This program is Free Software; you can redistribute it and/or
# modify it under the terms of the GNU General Public License
# as published by the Free Software Foundation; either version 2
# of the License, or (at your option) any later version.
#
# This program is distributed in the hope that it will be useful,
# but WITHOUT ANY WARRANTY; without even the implied warranty of
# MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
# GNU General Public License for more details.
#
# You should have received a copy of the GNU General Public License
# along with this program; if not, write to the Free Software
# Foundation, Inc., 59 Temple Place - Suite 330, Boston, MA 02111-1307, USA.
#
##############################################################################

import unittest
from xml.dom.minidom import parseString
from erp5.component.test.testDms import DocumentUploadTestCase


def getNodeContent(node):
  return node.childNodes[0].nodeValue


def getSubnodeContent(node, tag_name, index=0):
  try:
    return getNodeContent(node.getElementsByTagName(tag_name)[index])
  except IndexError:
    return None


class TestERP5Discussion(DocumentUploadTestCase):
  """Test for erp5_discussion business template.
  """
  def getTitle(self):
    return "Test ERP5 Discussion"

  def getBusinessTemplateList(self):
    """
    """
    return ('erp5_core',
            'erp5_base',
            'erp5_xhtml_style',
            'erp5_ingestion',
            'erp5_web',
            'erp5_dms',
            'erp5_knowledge_pad',
            'erp5_rss_style',
            'erp5_jquery',
            'erp5_discussion', )

  def beforeTearDown(self):
    self.abort()
    for module in (self.portal.discussion_thread_module,):
      module.manage_delObjects(list(module.objectIds()))
    self.tic()

  def stepCreateThread(self):

    module =  self.portal.getDefaultModule("Discussion Thread")
    return module.newContent(portal_type="Discussion Thread")

  def stepCreatePost(self,thread):
    return thread.newContent(portal_type="Discussion Post")

  def stepCreateForum(self, group):
    module =  self.portal.getDefaultModule("Discussion Forum")
    forum = module.newContent(portal_type="Discussion Forum")
    forum.setMultimembershipCriterionBaseCategoryList(['group'])
    forum.setMembershipCriterionCategoryList([group.getRelativeUrl()])
    forum.edit(criterion_property=("portal_type",))
    forum.setCriterion("portal_type", ["Discussion Thread"])
    forum.publish()
    return forum

  def stepCreateForumWebSection(self, group, web_site):
    web_section = web_site.newContent(portal_type='Web Section')
    web_section.setMultimembershipCriterionBaseCategoryList(['group'])
    web_section.setMembershipCriterionCategoryList([group.getRelativeUrl()])
    web_section.edit(criterion_property=("portal_type",))
    web_section.setCriterion("portal_type", ["Discussion Forum"])
    module =  self.portal.getDefaultModule("Discussion Forum")
    forum = module.newContent(portal_type="Discussion Forum")
    forum.setMultimembershipCriterionBaseCategoryList(['group'])
    forum.setMembershipCriterionCategoryList([group.getRelativeUrl()])
    forum.edit(criterion_property=("portal_type",))
    forum.setCriterion("portal_type", ["Discussion Thread"])
    forum.publish()
    return web_section

  def test_00_createDiscussionForum(self):
    """Create a new discussion forum"""

    module =  self.portal.getDefaultModule("Discussion Forum")
    module.newContent(portal_type="Discussion Forum")
    self.tic()

  def test_01_createDiscussionThread(self):
    """Create a new discussion thread"""

    self.stepCreateThread()
    self.tic()

  def test_02_createDiscussionPost(self):
    """Create a disucssion post inside a discussion thread"""

    thread = self.stepCreateThread()
    post = self.stepCreatePost(thread)
    # post is not indexed yet
    self.assertSameSet([], thread.DiscussionThread_getDiscussionPostList())

    # not indexed but its relative url is passed through REQUEST
    self.app.REQUEST.set('post_relative_url', post.getRelativeUrl())
    self.assertSameSet([post], thread.DiscussionThread_getDiscussionPostList())
    self.tic()

    # indexed already
    self.assertSameSet([post], thread.DiscussionThread_getDiscussionPostList())

  def test_03_createDiscussionForum(self):
    """
      Create a discussion forum
    """
    portal = self.portal

    # create forum & set predicates
    group1 = portal.portal_categories.group.newContent(portal_type='Category',
                                                       title = 'Group 1')
    forum = self.stepCreateForum(group1)
    self.assertTrue(forum)
    self.assertEqual(forum.getPortalType(), "Discussion Forum")
    self.assertEqual([group1.getRelativeUrl()], forum.getMembershipCriterionCategoryList())
    self.assertEqual([(x.property, x.identity) for x in forum.getCriterionList()],
                      [("portal_type", ['Discussion Thread'])])
    self.assertSameSet([], forum.DiscussionForum_getDiscussionThreadList())

  def test_04_createDiscussionThread(self):
    """
      Create a discussion thread
    """
    portal = self.portal
    discussion_thread_id_set = set(portal.discussion_thread_module.objectIds())

    # create forum & set predicates
    group1 = portal.portal_categories.group.newContent(portal_type='Category',
                                                       title = 'Group 1')
    forum = self.stepCreateForum(group1)

    forum.DiscussionForum_createNewDiscussionThread('test1-new', 'test1 body')
    discussion_thread, = [x for x in self.portal.discussion_thread_module.objectValues() \
                          if x.getId() not in discussion_thread_id_set]
    discussion_thread_id_set.add(discussion_thread.getId())
    self.assertTrue(discussion_thread.getReference().startswith("test1-new-"))
    # not indexed yet
    self.assertSameSet([], forum.DiscussionForum_getDiscussionThreadList())

    self.tic()
    # indexed already
    self.assertSameSet([discussion_thread], [x.getObject() for x in forum.DiscussionForum_getDiscussionThreadList()])
    # test old size parameter backward compatibility
    self.assertSameSet([discussion_thread], [x.getObject() for x in forum.DiscussionForum_getDiscussionThreadList(size=1)])
    discussion_post = discussion_thread.contentValues(filter={'portal_type': 'Discussion Post'})[0]
    attachment_list = discussion_post.DiscussionPost_getAttachmentList()
    self.assertEqual(discussion_thread.getValidationState(), 'shared')
    self.assertEqual(0, len(attachment_list))

    # check attachment creation
    file_ = self.makeFileUpload('TEST-en-002.doc')
    forum.DiscussionForum_createNewDiscussionThread('test1-new-with-attachment', 'test1 body', file=file_)
    discussion_thread, = [x for x in self.portal.discussion_thread_module.objectValues() \
                          if x.getId() not in discussion_thread_id_set]
    discussion_thread_id_set.add(discussion_thread.getId())
    self.assertTrue(discussion_thread.getReference().startswith("test1-new-with-attachment-"))
    self.tic()

    discussion_post = discussion_thread.contentValues(filter={'portal_type': 'Discussion Post'})[0]
    attachment_list = discussion_post.DiscussionPost_getAttachmentList()
    self.assertEqual(discussion_thread.getValidationState(), 'shared')
    self.assertEqual(1, len(attachment_list))
    self.assertEqual(discussion_post.getSuccessor(),
                     attachment_list[0]['relative_url'])

  def test_05_createDiscussionThread_webSectionBackwardCompatibility(self):
    """
      Create a disucssion thread (old web section)
    """
    portal = self.portal
    discussion_thread_id_set = set(portal.discussion_thread_module.objectIds())

    # create web section, forum & set predicates
    group1 = portal.portal_categories.group.newContent(portal_type='Category',
                                                       title = 'Group 1')
    web_site = portal.web_site_module.newContent(portal_type='Web Site')
    web_section1 = self.stepCreateForumWebSection(group1, web_site)
    self.tic()

    # check forum is created and linked
    forum = web_section1.WebSection_getRelatedForum()
    self.assertTrue(forum)
    self.assertEqual(forum.getPortalType(), "Discussion Forum")
    self.assertEqual([group1.getRelativeUrl()], forum.getMembershipCriterionCategoryList())
    self.assertEqual([(x.property, x.identity) for x in forum.getCriterionList()],
                      [("portal_type", ['Discussion Thread'])])

    web_section1.WebSection_createNewDiscussionThread('test1-new', 'test1 body')
    discussion_thread, = [x for x in self.portal.discussion_thread_module.objectValues() \
                          if x.getId() not in discussion_thread_id_set]
    discussion_thread_id_set.add(discussion_thread.getId())
    self.assertTrue(discussion_thread.getReference().startswith("test1-new-"))
    # not indexed yet
    self.assertSameSet([], web_section1.WebSection_getDiscussionThreadList())

    # not indexed but its relative url is passed through REQUEST
    self.app.REQUEST.set('thread_relative_url', discussion_thread.getRelativeUrl())
    self.assertSameSet([discussion_thread], web_section1.WebSection_getDiscussionThreadList())

    self.tic()
    # indexed already
    self.assertSameSet([discussion_thread], web_section1.WebSection_getDiscussionThreadList())
    discussion_post = discussion_thread.contentValues(filter={'portal_type': 'Discussion Post'})[0]
    attachment_list = discussion_post.DiscussionPost_getAttachmentList()
    self.assertEqual(discussion_thread.getValidationState(), 'shared')
    self.assertEqual(0, len(attachment_list))

    # check attachment creation
    file_ = self.makeFileUpload('TEST-en-002.doc')
    web_section1.WebSection_createNewDiscussionThread('test1-new-with-attachment', 'test1 body', file=file_)
    discussion_thread, = [x for x in self.portal.discussion_thread_module.objectValues() \
                          if x.getId() not in discussion_thread_id_set]
    discussion_thread_id_set.add(discussion_thread.getId())
    self.assertTrue(discussion_thread.getReference().startswith("test1-new-with-attachment-"))
    self.tic()

    discussion_post = discussion_thread.contentValues(filter={'portal_type': 'Discussion Post'})[0]
    attachment_list = discussion_post.DiscussionPost_getAttachmentList()
    self.assertEqual(discussion_thread.getValidationState(), 'shared')
    self.assertEqual(1, len(attachment_list))

  def test_MultipleForum(self):
    """
      Test multiple forums may exists within same ERP5 Web Site.
    """
    portal = self.portal

    # create forums & set predicates
    group1 = portal.portal_categories.group.newContent(portal_type='Category',
                                                       title = 'Group 1')
    group2 = portal.portal_categories.group.newContent(portal_type='Category',
                                                       title = 'Group 2')
    self.tic()

    forum1 = self.stepCreateForum(group1)
    self.assertTrue(forum1)
    forum2 = self.stepCreateForum(group2)
    self.assertTrue(forum2)

    # add threads on forum context
    forum1.DiscussionForum_createNewDiscussionThread('test1', 'test1 body')
    forum2.DiscussionForum_createNewDiscussionThread('test2', 'test2 body')
    self.tic()
    discussion_thread_object1 = portal.portal_catalog.getResultValue(portal_type = 'Discussion Thread',
                                                                    title = 'test1')
    discussion_thread_object2 = portal.portal_catalog.getResultValue(portal_type = 'Discussion Thread',
                                                                    title = 'test2')

    self.assertEqual(group1, discussion_thread_object1.getGroupValue())
    self.assertEqual(group2, discussion_thread_object2.getGroupValue())

    # check forum predicate search.. on Discussion Forum context
    self.assertSameSet([discussion_thread_object1], [x.getObject() for x  in forum1.searchResults(portal_type="Discussion Thread")])
    self.assertSameSet([discussion_thread_object2], [x.getObject() for x  in forum2.searchResults(portal_type="Discussion Thread")])
    self.assertSameSet([discussion_thread_object1], [x.getObject() for x in forum1.DiscussionForum_getDiscussionThreadList()])
    self.assertSameSet([discussion_thread_object2], [x.getObject() for x in forum2.DiscussionForum_getDiscussionThreadList()])

    # test archiving threads so the do not belong any more to forum search
    discussion_thread_object1.archive()
    discussion_thread_object2.archive()
    self.tic()

    self.assertSameSet([discussion_thread_object1], [x.getObject() for x in forum1.DiscussionForum_getDiscussionThreadList()])
    self.assertSameSet([discussion_thread_object2], [x.getObject() for x in forum2.DiscussionForum_getDiscussionThreadList()])

  def test_MultipleForumBackwardCompatibility(self):
    """
      Test multiple forums may exists within same ERP5 Web Site. (using old web section)
    """
    portal = self.portal

    # create web sections, forums & set predicates
    group1 = portal.portal_categories.group.newContent(portal_type='Category',
                                                       title = 'Group 1')
    group2 = portal.portal_categories.group.newContent(portal_type='Category',
                                                       title = 'Group 2')
    web_site = portal.web_site_module.newContent(portal_type='Web Site')
    web_section1 = self.stepCreateForumWebSection(group1, web_site)
    web_section2 = self.stepCreateForumWebSection(group2, web_site)
    self.tic()

    forum1 = web_section1.WebSection_getRelatedForum()
    self.assertTrue(forum1)
    forum2 = web_section2.WebSection_getRelatedForum()
    self.assertTrue(forum2)

    # add threads on Web Section context
    web_section1.WebSection_createNewDiscussionThread('test1', 'test1 body')
    web_section2.WebSection_createNewDiscussionThread('test2', 'test2 body')
    self.tic()
    discussion_thread_object1 = portal.portal_catalog.getResultValue(portal_type = 'Discussion Thread',
                                                                    title = 'test1')
    discussion_thread_object2 = portal.portal_catalog.getResultValue(portal_type = 'Discussion Thread',
                                                                    title = 'test2')

    self.assertEqual(group1, discussion_thread_object1.getGroupValue())
    self.assertEqual(group2, discussion_thread_object2.getGroupValue())

    # check forum predicate search.. on Discussion Forum context
    self.assertSameSet([discussion_thread_object1], [x.getObject() for x  in forum1.searchResults(portal_type="Discussion Thread")])
    self.assertSameSet([discussion_thread_object2], [x.getObject() for x  in forum2.searchResults(portal_type="Discussion Thread")])

    # test RSS generation by testing indirectly its "get" method
    # (new post should be first in list)
    current_post_list = list(discussion_thread_object1.objectValues())
    new_post = discussion_thread_object1.newContent()
    self.tic()
    self.assertSameSet([new_post] + current_post_list, [x.getObject() for x in web_section1.WebSection_getLatestDiscussionPostList()])
    # test old size parameter backward compatibility
    self.assertEqual(1, len(web_section1.WebSection_getLatestDiscussionPostList(size=1)))

    # test archiving threads so the do not belong any more to web section document list
    discussion_thread_object1.archive()
    discussion_thread_object2.archive()
    self.tic()

    self.assertSameSet([], web_section1.getDocumentValueList())
    self.assertSameSet([], web_section2.getDocumentValueList())

    # test new thread reference do no overlap any other traversable object
    web_section1.WebSection_createNewDiscussionThread(web_section1.getId(), 'test reference using web section')
    web_section1.WebSection_createNewDiscussionThread('image_module', 'test1 body')
    web_section1.WebSection_createNewDiscussionThread('manage_main', 'test1 body')
    self.tic()
    self.assertNotEqual(web_section1.getId(),
                        portal.portal_catalog.getResultValue(
                          portal_type = 'Discussion Thread',
                          title = web_section1.getId()).getReference())
    self.assertNotEqual('image_module',
                        portal.portal_catalog.getResultValue(
                          portal_type = 'Discussion Thread',
                          title = 'image_module').getReference())
    self.assertNotEqual('manage_main',
                        portal.portal_catalog.getResultValue(
                          portal_type = 'Discussion Thread',
                          title = 'manage_main').getReference())

  def test_02_ReferenceGenerationFromString(self):
    s = "a test by ivan !@#$%^&*()[]\\é"
    self.assertEqual('a-test-by-ivan', self.portal.Base_generateReferenceFromString(s))

  def test_AttachmentIngestion(self):
    """
    Test the attachment of a CSV file, from both newDiscussionPost and newDiscussionThread
    use cases.
    CSV wasn't chosen randomly, as it may be subjected to a portal type migration through
    discover metadata, which used to cause a bug.
    """
    discussion_thread_id_set = set(self.portal.discussion_thread_module.objectIds())

    #web_site_value = self.portal.web_site_module.newContent(portal_type='Web Site')
    group1 = self.portal.portal_categories.group.newContent(portal_type='Category',
                                                       title = 'Group 1')
    forum = self.stepCreateForum(group1)
    self.tic()
    file_ = self.makeFileUpload('simple.csv')
    forum.DiscussionForum_createNewDiscussionThread(
      "Thread Title",
      "Post Content",
      file=file_
    )
    self.tic()
    thread_value, = [
      x for x in self.portal.discussion_thread_module.objectValues()
      if x.getId() not in discussion_thread_id_set
    ]

    post_value, = thread_value.objectValues(portal_type='Discussion Post')
    tested_post_value_set = {post_value,}
    attachment_list = post_value.DiscussionPost_getAttachmentList()
    self.assertEqual(1, len(attachment_list))

    thread_value.DiscussionThread_createNewDiscussionPost(
      title="Post Title",
      text_content="Post Content",
      file=file_,
    )
    self.tic()
    post_value, = [
      x for x in thread_value.objectValues()
      if x not in tested_post_value_set
    ]
    attachment_list = post_value.DiscussionPost_getAttachmentList()
    self.assertEqual(1, len(attachment_list))

  def test_AttachmentIngestionBackwardCompatibility(self):
    """
    test_AttachmentIngestion (using old web section)
    """
    discussion_thread_id_set = set(self.portal.discussion_thread_module.objectIds())

    web_site_value = self.portal.web_site_module.newContent(portal_type='Web Site')
    group1 = self.portal.portal_categories.group.newContent(portal_type='Category',
                                                       title = 'Group 1')
    web_section_value = self.stepCreateForumWebSection(group1, web_site_value)
    self.tic()
    file_ = self.makeFileUpload('simple.csv')
    web_section_value.WebSection_createNewDiscussionThread(
      "Thread Title",
      "Post Content",
      file=file_
    )
    self.tic()
    thread_value, = [
      x for x in self.portal.discussion_thread_module.objectValues()
      if x.getId() not in discussion_thread_id_set
    ]

    post_value, = thread_value.objectValues(portal_type='Discussion Post')
    tested_post_value_set = {post_value,}
    attachment_list = post_value.DiscussionPost_getAttachmentList()
    self.assertEqual(1, len(attachment_list))

    thread_value.DiscussionThread_createNewDiscussionPost(
      title="Post Title",
      text_content="Post Content",
      file=file_,
    )
    self.tic()
    post_value, = [
      x for x in thread_value.objectValues()
      if x not in tested_post_value_set
    ]
    attachment_list = post_value.DiscussionPost_getAttachmentList()
    self.assertEqual(1, len(attachment_list))

  # ---------------------------------------------------------------
  # DiscussionForum_viewLatestPostListAsRSS - project-app RSS feed
  # ---------------------------------------------------------------

  def _createForumThreadWithPosts(self, n_posts=2):
    """Published group-predicate forum + one shared thread with n_posts posts."""
    portal = self.portal
    existing = set(portal.discussion_thread_module.objectIds())
    group = portal.portal_categories.group.newContent(
      portal_type='Category', title='RSS Feed Group')
    forum = self.stepCreateForum(group)
    forum.DiscussionForum_createNewDiscussionThread('rss-feed-thread', 'first post')
    self.tic()
    thread, = [x for x in portal.discussion_thread_module.objectValues()
               if x.getId() not in existing]
    for i in range(n_posts - 1):
      thread.DiscussionThread_createNewDiscussionPost(
        title='reply %d' % (i + 1), text_content='reply body %d' % (i + 1))
    self.tic()
    return forum, thread

  def test_rss_feed_renders_items(self):
    """The feed renders RSS with one <item> per post."""
    forum, _thread = self._createForumThreadWithPosts(n_posts=2)
    rss_xml = forum.DiscussionForum_viewLatestPostListAsRSS()
    self.assertIn('<rss', rss_xml)
    items = parseString(rss_xml).getElementsByTagName('item')
    self.assertTrue(len(items) >= 2, 'feed should list both posts')

  def test_rss_feed_guid_is_opaque_unique_post_url(self):
    """Each item <guid> is the post relative URL: opaque (not http), contains
    discussion_thread_module/, and unique per post (reader dedup)."""
    forum, _thread = self._createForumThreadWithPosts(n_posts=2)
    doc = parseString(forum.DiscussionForum_viewLatestPostListAsRSS())
    guids = [g for g in
             (getSubnodeContent(i, 'guid') for i in doc.getElementsByTagName('item'))
             if g]
    self.assertTrue(guids, 'feed items must have <guid>')
    for guid in guids:
      self.assertFalse(guid.startswith('http://') or guid.startswith('https://'),
                       'guid should be opaque, not a URL: %r' % guid)
      self.assertIn('discussion_thread_module/', guid)
    self.assertEqual(len(guids), len(set(guids)), 'guids must be unique per post')

  def test_web_reply_dialog_keeps_the_old_web_layout(self):
    """Old web themes size the reply editor only in the 'left reply-dialog'
    group, while RenderJS shows it full width in 'center', so the web Reply
    button renders a web copy of the stock dialog."""
    skin = self.portal.portal_skins.erp5_discussion
    stock_form = skin.DiscussionThread_viewCreateNewDiscussionPostDialog
    web_form = skin.DiscussionThread_viewCreateNewDiscussionPostWebDialog
    self.assertIn('your_text_content', [
      field.getId() for field in stock_form.get_fields_in_group('center')])
    self.assertEqual(
      ['your_title', 'your_text_content', 'your_file', 'your_captcha'],
      [field.getId() for field in web_form.get_fields_in_group('left reply-dialog',
                                                               include_disabled=True)])
    self.assertEqual((stock_form.title, stock_form.action, stock_form.enctype),
                     (web_form.title, web_form.action, web_form.enctype))
    for field in web_form.get_fields():
      self.assertEqual((stock_form.getId(), field.getId()),
                       (field.values['form_id'], field.values['field_id']))

  def test_web_reply_button_renders_the_web_dialog(self):
    html = self.stepCreateThread().DiscussionThread_redirectCreateNewDiscussionPost()
    self.assertIn('DiscussionThread_viewCreateNewDiscussionPostWebDialog', html)
    self.assertIn('class="left reply-dialog', html)

  def test_thread_reader_gets_the_post_count(self):
    """The thread reader shows "Page x of N" from this count, computed when
    the page is rendered, so it costs no extra request."""
    thread = self.stepCreateThread()
    self.stepCreatePost(thread)
    self.stepCreatePost(thread)
    self.tic()
    renderjs_extra = dict(
      thread.DiscussionThread_viewPostList.my_posts.get_value('renderjs_extra'))
    self.assertEqual(2, renderjs_extra['post_count'])

def test_suite():
  suite = unittest.TestSuite()
  suite.addTest(unittest.defaultTestLoader.loadTestsFromTestCase(TestERP5Discussion))
  return suite