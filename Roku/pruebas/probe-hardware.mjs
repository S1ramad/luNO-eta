// Replace only device I/O in the compiled probe. The production polling,
// validation, cancellation, cleanup and parsing code still executes.
export function hardwareProbe(source, unsafe = false) {
  let adapted = source
    .replaceAll('CreateObject("roFileSystem")', "arFakeFs()")
    .replaceAll('CreateObject("roUrlTransfer")', "arFakeTransfer()")
    .replaceAll('CreateObject("roTimespan")', "arFakeTimer()")
    .replaceAll("wait(50, port)", "arFakeWait()")
    .replaceAll('type(event) = "roUrlEvent"', "event <> invalid");
  if (unsafe) {
    adapted = adapted.replace('if not stat.doesExist("size") then return -1',
      'if not stat.doesExist("size") then throw "Type Mismatch"');
  }
  return adapted + `
function arFakeFs() as object
  return { stat: arFakeStat }
end function
function arFakeStat(path as string) as object
  g = getGlobalAA() : state = g.arTest
  fs = CreateObject("roFileSystem")
  if not fs.exists(path) then
    if right(path, 4) = ".tmp" then state.missingTmp = state.missingTmp + 1 else state.missingFinal = state.missingFinal + 1
    return {}
  end if
  return fs.stat(path)
end function
function arFakeTransfer() as object
  return { setMessagePort: arFakeOne, setUrl: arFakeOne, setCertificatesFile: arFakeOne, initClientCertificates: arFakeNoArgs, addHeader: arFakeTwo, asyncGetToFile: arFakeStart, asyncCancel: arFakeCancel }
end function
function arFakeOne(a as dynamic) as boolean
  return true
end function
function arFakeTwo(a as dynamic, b as dynamic) as boolean
  return true
end function
function arFakeNoArgs() as boolean
  return true
end function
function arFakeStart(path as string) as boolean
  g = getGlobalAA() : g.arTest.path = path
  return true
end function
function arFakeCancel() as boolean
  g = getGlobalAA() : g.arTest.cancelled = true
  return true
end function
function arFakeTimer() as object
  return { mark: arFakeNoArgs, totalMilliseconds: arFakeElapsed }
end function
function arFakeElapsed() as integer
  g = getGlobalAA() : state = g.arTest
  if state.mode = "timeout" then return state.polls * 1000
  return state.polls
end function
function arFakeWait() as dynamic
  g = getGlobalAA() : state = g.arTest
  state.polls = state.polls + 1
  if state.mode = "throw" and state.polls >= 3 then throw "simulated device failure"
  if state.mode = "timeout" then return invalid
  if state.polls < 3 then return invalid
  if state.mode = "oversize" then
    state.data.writeFile(state.path + ".tmp")
    return invalid
  end if
  if state.mode <> "fail" then state.data.writeFile(state.path)
  return { getResponseCode: arFakeCode, getResponseHeadersArray: arFakeHeaders }
end function
function arFakeCode() as integer
  g = getGlobalAA()
  if g.arTest.mode = "fail" then return 500
  if g.arTest.mode = "full200" then return 200
  return 206
end function
function arFakeHeaders() as object
  g = getGlobalAA() : state = g.arTest
  if state.mode = "badheader" then return [{ "content-range": invalid }]
  size = state.data.count()
  return [{ "content-range": "bytes 0-" + arNumberText(size - 1) + "/" + arNumberText(size) }]
end function
`;
}
