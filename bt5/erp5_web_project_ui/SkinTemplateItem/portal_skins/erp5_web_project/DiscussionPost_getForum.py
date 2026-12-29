"""Return the Discussion Forum of this post, looked up once per thread and request."""
cache = context.REQUEST.other.setdefault(script.getId(), {})
thread = context.getParentValue()
key = thread.getRelativeUrl()
if key not in cache:
  cache[key] = thread.DiscussionThread_getDiscussionForum()
return cache[key]
