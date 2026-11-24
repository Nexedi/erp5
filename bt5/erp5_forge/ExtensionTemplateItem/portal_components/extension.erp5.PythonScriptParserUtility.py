import ast
import os
import os.path

import Products.ERP5


class Visitor(ast.NodeVisitor):

  def __init__(self, func_name):
    super(Visitor, self).__init__()
    self.func_name = func_name
    self.result = []

  def visit_Call(self, node):
    func = node.func
    if ((isinstance(func, ast.Name) and func.id == self.func_name) or
        (isinstance(func, ast.Attribute) and func.attr == self.func_name)):
      if node.args:
        value = concatenate_add_const_value(node.args[0])
        if value is not None:
          self.result.append(value)
    # Visit nested calls (in the function expression and in all arguments)
    self.generic_visit(node)


def concatenate_add_const_value(node):
  """Return the string built from constants joined with `+`, or None if the
  expression can't be resolved statically (variables, `%` formatting, ...)."""
  if isinstance(node, ast.Constant):
    return node.value if isinstance(node.value, str) else None
  if isinstance(node, ast.BinOp) and isinstance(node.op, ast.Add):
    left = concatenate_add_const_value(node.left)
    right = concatenate_add_const_value(node.right)
    if left is None or right is None:
      return None
    return left + right
  # Anything else (including ast.Mod) can't be handled statically.
  return None


def getFunctionFirstArgumentValue(func_name, source):
  tree = ast.parse(source)
  visitor = Visitor(func_name)
  visitor.visit(tree)
  return visitor.result


#
# Collect translation message from products
#
def findMessageListFromPythonInProduct(function_name_list):
  product_dir = os.path.dirname(Products.ERP5.__path__[0])
  erp5_product_list = ('CMFActivity', 'CMFCategory',
                       'ERP5', 'ERP5Catalog',
                       'ERP5Form', 'ERP5OOo', 'ERP5Security',
                       'ERP5Type', 'ERP5Wizard',
                       'HBTreeFolder2', 'MailTemplates', 'TimerService',
                       'ZMySQLDA', 'ZSQLCatalog',
                       )
  result = []

  def findStaticMessage(file_path):
    with open(file_path, encoding='utf-8') as f:
      source = f.read()
    for func_name in function_name_list:
      if '%s(' % func_name in source:
        try:
          message_list = getFunctionFirstArgumentValue(func_name, source)
        except SyntaxError:
          # e.g. leftover Python 2 only files
          continue
        for m in message_list:
          result.append((m, file_path))

  for product_name in erp5_product_list:
    for dirname, _, filename_list in os.walk(
        os.path.join(product_dir, product_name)):
      for filename in filename_list:
        if filename.endswith('.py'):
          findStaticMessage(os.path.join(dirname, filename))
  return result
