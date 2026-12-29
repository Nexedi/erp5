"""Item title in the feed of every forum: the post title after its forum."""
forum = context.DiscussionPost_getForum()
forum_title = forum.getTitle() if forum is not None else ''
if not forum_title:
  return context.getTitle()
return '[%s] %s' % (forum_title, context.getTitle())
