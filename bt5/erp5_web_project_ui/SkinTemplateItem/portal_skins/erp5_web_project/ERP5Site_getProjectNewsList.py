import json

NEWS_LIMIT = 10
portal = context.getPortalObject()

document_list = [brain.getObject() for brain in
                 context.WebSection_getLatestForumPostList(limit=NEWS_LIMIT)]
document_list.extend([brain.getObject() for brain in portal.portal_catalog(
  portal_type='Bug Line',
  simulation_state=('planned', 'started', 'delivered'),
  sort_on=(('modification_date', 'DESC'),),
  limit=NEWS_LIMIT)])
document_list.sort(key=lambda document: document.getModificationDate(), reverse=True)

return json.dumps([{
  'type': 'Bug' if document.getPortalType() == 'Bug Line' else 'Forum',
  'title': document.getParentValue().getTitle(),
  'author': document.getSourceTitle(checked_permission='View') or '',
  'date': document.getModificationDate().ISO8601(),
  'relative_url': document.getRelativeUrl(),
} for document in document_list[:NEWS_LIMIT]])
