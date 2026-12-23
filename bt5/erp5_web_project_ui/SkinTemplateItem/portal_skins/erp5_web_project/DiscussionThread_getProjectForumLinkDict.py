"""Title and project-app URL of the forum of this thread, empty if it has none."""
forum = context.DiscussionThread_getDiscussionForum()
if forum is None:
  return {'title': '', 'url': ''}
return {
  'title': forum.getTitleOrId(),
  'url': '#!push_history_stored_state?n.jio_key=%s&n.page=form&n.view=view'
         % forum.getRelativeUrl(),
}
