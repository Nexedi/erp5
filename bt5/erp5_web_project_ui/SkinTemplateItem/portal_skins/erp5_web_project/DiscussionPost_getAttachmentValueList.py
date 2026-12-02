"""
  Return the documents attached to a post that the user can view, for its app view.
"""
return context.getSuccessorValueList(checked_permission='View')
