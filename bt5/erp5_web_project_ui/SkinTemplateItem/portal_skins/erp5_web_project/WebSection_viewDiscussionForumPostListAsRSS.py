"""Serve the RSS feed of one forum from the forum feed section, so one access token covers every forum."""
from zExceptions import NotFound

forum_value = context.getPortalObject().portal_catalog.getResultValue(
  portal_type='Discussion Forum',
  id=forum,
)
if forum_value is None or forum_value.getId() != forum:
  raise NotFound(forum)
return forum_value.DiscussionForum_viewLatestPostListAsRSS()
