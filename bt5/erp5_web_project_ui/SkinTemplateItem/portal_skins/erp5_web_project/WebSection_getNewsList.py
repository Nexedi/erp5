"""Rows of the News feed: latest forum posts and sent bug messages of the last month, newest first."""
# NO _proxy_roles on purpose: the catalog security of the requesting user scopes the rows
from DateTime import DateTime
from Products.PythonScripts.standard import Object
from Products.ZSQLCatalog.SQLCatalog import SimpleQuery
from erp5.component.module.DateUtils import addToDate

NEWS_LIMIT = 50
portal = context.getPortalObject()
recent_query = SimpleQuery(
  modification_date=addToDate(DateTime(), {'month': -1}),
  comparison_operator='>=')


def getBugLineLink(bug_line):
  bug = bug_line.getParentValue()
  return ('%s/#!push_history_stored_state?p.jio_key=%s&p.page=form&p.view=view&'
          'n.jio_key=%s&n.page=form&n.view=view&n.last_post=%s'
          % (portal.absolute_url(), bug.getParentRelativeUrl(),
             bug.getRelativeUrl(),
             bug.countFolder(portal_type='Bug Line')[0][0]))


row_list = []
for brain in context.WebSection_getLatestForumPostList(limit=NEWS_LIMIT,
                                                       query=recent_query):
  post = brain.getObject()
  row_list.append((post, 'Forum', post.DiscussionPost_getRSSItemUrl(),
                   post.getTextContent()))
for brain in portal.portal_catalog(
    portal_type='Bug Line',
    simulation_state=('planned', 'started', 'delivered'),
    sort_on=(('modification_date', 'DESC'),),
    limit=NEWS_LIMIT,
    query=recent_query):
  bug_line = brain.getObject()
  row_list.append((bug_line, 'Bug', getBugLineLink(bug_line),
                   bug_line.BugLine_getContentOrTitle()))
row_list.sort(key=lambda row: row[0].getModificationDate(), reverse=True)

return [Object(
  title='[%s] %s' % (type_label, document.getParentValue().getTitle()),
  pubDate=document.getModificationDate(),
  author=document.getSourceTitle(checked_permission='View') or '',
  link=link,
  description=description or '',
  guid=document.getRelativeUrl(),
) for document, type_label, link, description in row_list[:NEWS_LIMIT]]
