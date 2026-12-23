"""Project-app deep-link to the reply dialog of this post's thread.

Cancelling the dialog opens the thread at this post.
"""
thread = context.getParentValue()
# Rank of this post in the thread reader order (creation_date ASC)
post_position = thread.countFolder(
  portal_type='Discussion Post',
  creation_date={'query': context.getCreationDate(), 'range': 'ngt'},
)[0][0]
return ('%s/#!display_erp5_dialog_with_history?p.jio_key=%s&p.page=form&'
        'p.view=view&p.last_post=%s&n.jio_key=%s&n.page=add_discussion_post'
        % (context.getPortalObject().absolute_url(), thread.getRelativeUrl(),
           post_position, thread.getRelativeUrl()))
