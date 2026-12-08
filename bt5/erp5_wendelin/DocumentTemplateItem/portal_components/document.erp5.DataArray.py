# -*- coding: utf-8 -*-
##############################################################################
#
# Copyright (c) 2015-2026 Nexedi SA and Contributors. All Rights Reserved.
#                    Ivan Tyagov <ivan@nexedi.com>
#
# This program is free software: you can Use, Study, Modify and Redistribute
# it under the terms of the GNU General Public License version 3, or (at your
# option) any later version, as published by the Free Software Foundation.
#
# You can also Link and Combine this program with other software covered by
# the terms of any of the Free Software licenses or any of the Open Source
# Initiative approved licenses and Convey the resulting work. Corresponding
# source of such a combination shall include the source code for all other
# software used.
#
# This program is distributed WITHOUT ANY WARRANTY; without even the implied
# warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.
#
# See COPYING file for full licensing terms.
# See https://www.nexedi.com/licensing for rationale and options.
#
##############################################################################
from AccessControl import ClassSecurityInfo
from Products.ERP5Type import Permissions, PropertySheet
from erp5.component.document.BigFile import BigFile
from wendelin.bigarray.array_zodb import ZBigArray
from erp5.component.document.File import _MARKER
from wendelin.bigarray.array_ram import RAMArray
import transaction


class DataArray(BigFile):
  """
  Represents a numpy representation of ndarray
  """

  meta_type = 'ERP5 Data Array'
  portal_type = 'Data Array'
  add_permission = Permissions.AddPortalContent

  # Declarative security
  security = ClassSecurityInfo()
  security.declareObjectProtected(Permissions.AccessContentsInformation)

  # Declarative properties
  property_sheets = ( PropertySheet.CategoryCore
                    , PropertySheet.SortIndex
                    , PropertySheet.DataArray
                    )

  security.declareProtected(Permissions.ModifyPortalContent, 'initArray')
  def initArray(self, shape, dtype):
    """
    Initialise array.
    """
    if self.__module__ == "erp5.temp_portal_type":
      array = RAMArray(shape, dtype)
    else:
      array = ZBigArray(shape, dtype)
    self._setArray(array)
    return array

  security.declareProtected(Permissions.AccessContentsInformation, 'getArray')
  def getArray(self, default=None):
    """
    Get numpy array value.
    """
    return getattr(self, 'array', None)

  def _setArray(self, value):
    """
      Set numpy array to this ERP5 Data Array.
    """
    self.array = value

    # ZBigArray requirement: before we can compute it (with subobject
    # .zfile) have to be made explicitly known to connection or current
    # transaction committed (XXX: impossible to use as raises ConflictErrors)
    transaction.commit()

  security.declareProtected(Permissions.AccessContentsInformation, 'getArraySlice')
  def getArraySlice(self, start, end):
    """
      Implement array slicing in its most simple list alike form.
      Any other advanced slicing techniques currently possible by getting
      array reference directly.
    """
    return self.getArray()[start:end]

  security.declareProtected(Permissions.AccessContentsInformation, 'getArrayIndex')
  def getArrayIndex(self, index):
    """
      Implement array indexing in its most simple list alike form.
      Any other advanced indexing techniques currently possible by getting
      array reference directly.
    """
    return self.getArray()[index]

  security.declareProtected(Permissions.AccessContentsInformation, 'getSize')
  def getSize(self):
    """
       Implement getSize interface for ndarray
    """
    array = self.getArray()
    if array is None:
      return 0
    else:
      return array.nbytes

  security.declareProtected(Permissions.AccessContentsInformation, 'getArrayShape')
  def getArrayShape(self):
    """
    Get numpy array shape.
    """
    zarray = self.getArray()
    if zarray is not None:
      return zarray.shape

  security.declareProtected(Permissions.AccessContentsInformation, 'getArrayDtype')
  def getArrayDtype(self):
    """
    Get numpy array dtype.
    """
    zarray = self.getArray()
    if zarray is not None:
      return zarray.dtype

  security.declareProtected(Permissions.AccessContentsInformation, 'getArrayDtypeNames')
  def getArrayDtypeNames(self):
    """
    Get numpy array dtype names
    """
    zarray = self.getArray()
    if zarray is not None:
      return zarray.dtype.names

  security.declareProtected(Permissions.AccessContentsInformation, 'setArrayDtypeNames')
  def setArrayDtypeNames(self, names):
    """
    Set numpy array dtype names
    """
    self.getArray().dtype.names = names

  security.declareProtected(Permissions.View, 'index_html')
  def index_html(self, REQUEST, RESPONSE, format=_MARKER, inline=_MARKER, **kw): # pylint:disable=redefined-builtin
    """
      Support streaming
    """
    range_body = self._range_request_handler(REQUEST, RESPONSE)
    if range_body is not None:
      # we serve a chunk of content in response to a range request.
      return range_body

    # return default view
    return self.view()

  def _range_request_handler(self, REQUEST, RESPONSE):
    # convert ranges from bytes to array indices
    slice_index = REQUEST.get('slice_index', None)
    if slice_index is not None:
      RESPONSE.setHeader("Content-Type", "application/octet-stream")
      slice_index_list = []
      for index in slice_index:
        slice_index_list.append(slice(index.get('start'),
                                      index.get('stop'),
                                      index.get('step')))
      list_index = REQUEST.get('list_index', None)
      if list_index is not None:
        return self.getArray()[tuple(slice_index_list)][list_index].tobytes()
      return self.getArray()[tuple(slice_index_list)].tobytes()

    data = ArrayByteIter(self.getArray())
    return self._iter_range(REQUEST, RESPONSE, data)


class ArrayByteIter(object):
  """Helper to iterate array data"""

  def __init__(self, array):
    self.array = array
    self._nbytes = array.nbytes if array is not None else None

  def __getitem__(self, key):
    view = self.array[:].view('<b').reshape((-1,))
    if isinstance(key, slice):
      return view[key.start:key.stop].tobytes()
    return view[key].tobytes()

  def iterate(self, start, size, chunk_size=1 << 16):
    if self._nbytes is None:
      return
    view = self.array[:].view('<b').reshape((-1,))
    end = min(start + size, self._nbytes)
    for i in range(start, end, chunk_size):
      yield view[i:min(i + chunk_size, end)].tobytes()
