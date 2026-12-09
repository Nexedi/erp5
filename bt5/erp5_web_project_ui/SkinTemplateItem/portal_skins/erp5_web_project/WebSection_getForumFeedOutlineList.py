"""Return one OPML outline per Discussion Forum the user can read, all feed urls sharing one access token."""
from ZTUtils import make_query

portal = context.getPortalObject()
feed_url = context.Base_getRssAccessUrl('WebSection_viewDiscussionForumPostListAsRSS')
app_url = portal.absolute_url()

outline_list = []
for brain in portal.portal_catalog(
    portal_type='Discussion Forum',
    validation_state=('published', 'published_alive', 'released',
                      'released_alive', 'shared', 'shared_alive'),
    sort_on=(('title', 'ASC'),)):
  forum = brain.getObject()
  outline_list.append({
    'title': forum.getTitle(),
    'html_url': '%s/#/%s' % (app_url, forum.getRelativeUrl()),
    'xml_url': '%s&%s' % (feed_url, make_query(forum=forum.getId())),
  })
return outline_list
