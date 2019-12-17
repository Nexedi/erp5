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
import operator
import numpy as np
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
    zbigarray = self.getArray()
    slice_index = REQUEST.get('slice_index', None)
    start_date = REQUEST.get('start_date', None)
    stop_date = REQUEST.get('stop_date', None)
    has_slice_index = slice_index is not None
    has_date_range = start_date is not None and stop_date is not None
    if has_slice_index or has_date_range:
      RESPONSE.setHeader("Content-Type", "application/octet-stream")
      if has_slice_index:
        slice_index_list = []
        for index in slice_index:
          slice_index_list.append(slice(index.get('start'),
                                        index.get('stop'),
                                        index.get('step')))
      else:  # -> has_date_range
        slice_index_list = self._get_date_slice_index_list(zbigarray, start_date, stop_date)

      list_index = REQUEST.get('list_index', None)
      view = zbigarray[tuple(slice_index_list)]
      return (view if list_index is None else view[list_index]).tobytes()

    data = ArrayByteIter(zbigarray)
    return self._iter_range(REQUEST, RESPONSE, data)

  def _get_date_slice_index_list(self, zbigarray, start_date, stop_date):
    """Return a slice using the earliest qualifying start date and
    the latest qualifying stop date, selecting the first occurrence
    in case of duplicate dates.
    """

    # Process records in chunks to avoid loading the entire array
    # into memory.
    size = zbigarray.size
    if size == 0:
      return [slice(0, 0)]
    start_date, stop_date = (np.datetime64(d) for d in (start_date, stop_date))
    rows_per_chunk = max(1, (1 << 20) // zbigarray.itemsize)
    start_index = stop_index = None
    start_value = stop_value = None
    for chunk_start in range(0, size, rows_per_chunk):
      view = zbigarray[chunk_start:chunk_start + rows_per_chunk]
      start_value, start_index = _update_boundary(
        view['start_date'], start_date, chunk_start,
        start_value, start_index,
        matches=operator.ge,
        is_better=operator.lt,
        select_index=np.argmin,
      )
      stop_value, stop_index = _update_boundary(
        view['stop_date'], stop_date, chunk_start,
        stop_value, stop_index,
        matches=operator.le,
        is_better=operator.gt,
        select_index=np.argmax,
      )
    if start_index is None or stop_index is None:
      return [slice(0, 0)]
    return [slice(start_index, stop_index + 1)]


def _update_boundary(
  date_view, date, chunk_start, best_value, best_index, matches, is_better, select_index
):
  valid_idx = np.where(matches(date_view, date))[0]
  if len(valid_idx):
    local_index = valid_idx[select_index(date_view[valid_idx])]
    candidate_value = date_view[local_index]
    if best_value is None or is_better(candidate_value, best_value):
      return candidate_value, chunk_start + local_index
  return best_value, best_index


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
