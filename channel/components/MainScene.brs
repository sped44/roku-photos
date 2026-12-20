sub init()
    m.top.setFocus(true)

    m.chrome = m.top.findNode("chrome")
    m.titleLabel = m.top.findNode("titleLabel")
    m.statusLabel = m.top.findNode("statusLabel")
    m.codeLabel = m.top.findNode("codeLabel")
    m.hintLabel = m.top.findNode("hintLabel")
    m.photoA = m.top.findNode("photoA")
    m.photoB = m.top.findNode("photoB")
    m.videoPlayer = m.top.findNode("videoPlayer")
    m.fadeAnim = m.top.findNode("fadeAnim")
    m.fadeOutInterp = m.top.findNode("fadeOutInterp")
    m.fadeInInterp = m.top.findNode("fadeInInterp")
    m.kenBurnsAnim = m.top.findNode("kenBurnsAnim")
    m.kenBurnsScale = m.top.findNode("kenBurnsScale")

    m.frontIsA = true
    m.registry = CreateObject("roRegistrySection", "roku_photos")
    m.deviceToken = m.registry.read("device_token")
    m.apiBaseUrl = resolveApiBaseUrl()
    m.playlist = invalid
    m.playlistUpdatedAt = ""
    m.index = 0
    m.photoDwellSeconds = 7
    m.shuffle = true
    m.httpPurpose = ""

    m.slideTimer = CreateObject("roSGNode", "Timer")
    m.slideTimer.repeat = false
    m.slideTimer.observeField("fire", "onSlideTimer")

    m.pollTimer = CreateObject("roSGNode", "Timer")
    m.pollTimer.repeat = true
    m.pollTimer.duration = 2
    m.pollTimer.observeField("fire", "onPollTimer")

    m.refreshTimer = CreateObject("roSGNode", "Timer")
    m.refreshTimer.repeat = true
    m.refreshTimer.duration = 15
    m.refreshTimer.observeField("fire", "onRefreshTimer")

    m.videoPlayer.observeField("state", "onVideoState")

    m.bufferTimer = CreateObject("roSGNode", "Timer")
    m.bufferTimer.repeat = false
    m.bufferTimer.duration = 90
    m.bufferTimer.observeField("fire", "onBufferTimeout")

    ' A slide's dwell time starts only once its photo has loaded.
    m.awaitingPhoto = false
    m.videoFailed = false
    m.preparedVideos = {}
    m.prepareTasks = []
    m.photoA.observeField("loadStatus", "onPhotoLoadStatus")
    m.photoB.observeField("loadStatus", "onPhotoLoadStatus")

    m.photoLoadTimer = CreateObject("roSGNode", "Timer")
    m.photoLoadTimer.repeat = false
    m.photoLoadTimer.duration = 45
    m.photoLoadTimer.observeField("fire", "onPhotoLoadTimeout")

    ' Preload the next photo after the crossfade is done with the back poster.
    m.preloadTimer = CreateObject("roSGNode", "Timer")
    m.preloadTimer.repeat = false
    m.preloadTimer.duration = 1.5
    m.preloadTimer.observeField("fire", "onPreloadTimer")

    showChrome(true)
    showStatus("Connecting to " + m.apiBaseUrl)

    if m.deviceToken <> invalid and m.deviceToken <> "" then
        fetchPlaylist(false)
    else
        startPairing()
    end if
end sub

function resolveApiBaseUrl() as string
    saved = m.registry.read("api_base_url")
    if saved <> invalid and saved <> "" then
        return stripTrailingSlash(saved)
    end if
    return stripTrailingSlash(m.top.apiBaseUrl)
end function

function stripTrailingSlash(url as string) as string
    if Right(url, 1) = "/" then
        return Left(url, Len(url) - 1)
    end if
    return url
end function

sub showChrome(show as boolean)
    m.chrome.visible = show
end sub

sub showStatus(text as string)
    m.statusLabel.text = text
    if text <> "" then
        showChrome(true)
    end if
end sub

sub runHttp(method as string, url as string, headers as object, body as string, purpose as string)
    task = CreateObject("roSGNode", "HttpTask")
    task.observeField("response", "onHttpResponse")
    task.method = method
    task.url = url
    task.headers = headers
    task.body = body
    m.httpPurpose = purpose
    m.httpTask = task
    task.control = "RUN"
end sub

sub startPairing()
    m.phase = "pair_start"
    m.top.keepAwake = false
    m.refreshTimer.control = "stop"
    showChrome(true)
    showStatus("Starting device pairing…")
    m.codeLabel.text = ""
    m.hintLabel.text = ""
    runHttp("POST", m.apiBaseUrl + "/api/pair/start", [], "", "pair_start")
end sub

sub onPollTimer()
    if m.phase <> "pair_poll" then
        return
    end if
    runHttp("GET", m.apiBaseUrl + "/api/pair/status?code=" + m.pairCode, [], "", "pair_poll")
end sub

sub onRefreshTimer()
    if m.phase <> "slideshow" then
        return
    end if
    if m.deviceToken = invalid or m.deviceToken = "" then
        return
    end if
    headers = []
    headers.Push("Authorization: Bearer " + m.deviceToken)
    runHttp("GET", m.apiBaseUrl + "/api/playlist", headers, "", "playlist_refresh")
end sub

sub fetchPlaylist(silent as boolean)
    if not silent then
        m.phase = "playlist"
        hideMedia()
        m.codeLabel.text = ""
        m.hintLabel.text = ""
        showStatus("Loading playlist…")
    end if
    headers = []
    headers.Push("Authorization: Bearer " + m.deviceToken)
    purpose = "playlist"
    if silent then
        purpose = "playlist_refresh"
    end if
    runHttp("GET", m.apiBaseUrl + "/api/playlist", headers, "", purpose)
end sub

function shuffleCopy(items as object) as object
    out = []
    for each item in items
        out.Push(item)
    end for
    n = out.Count()
    if n < 2 then
        return out
    end if
    for i = n - 1 to 1 step -1
        j = Rnd(i + 1) - 1
        tmp = out[i]
        out[i] = out[j]
        out[j] = tmp
    end for
    return out
end function

sub applyPlaylist(data as object, restart as boolean)
    if data.items = invalid or data.items.Count() = 0 then
        m.refreshTimer.control = "stop"
        hideMedia()
        showChrome(true)
        showStatus("Playlist empty. Pick media on the companion site, then press OK.")
        m.phase = "empty"
        m.top.keepAwake = false
        return
    end if

    m.shuffle = true
    if data.config <> invalid then
        if data.config.photoDwellSeconds <> invalid then
            m.photoDwellSeconds = data.config.photoDwellSeconds
        end if
        if data.config.shuffle = false then
            m.shuffle = false
        end if
    end if

    if m.shuffle then
        m.playlist = shuffleCopy(data.items)
    else
        m.playlist = data.items
    end if

    if data.updatedAt <> invalid then
        m.playlistUpdatedAt = data.updatedAt
    end if
    m.phase = "slideshow"
    m.top.keepAwake = true
    m.refreshTimer.control = "start"
    if restart then
        m.index = 0
        playCurrent()
    end if
end sub

sub onHttpResponse()
    resp = m.httpTask.response
    purpose = m.httpPurpose
    if resp = invalid then
        return
    end if

    if resp.ok <> true then
        if purpose = "playlist_refresh" then
            return
        end if
        showChrome(true)
        showStatus("Error " + StrI(resp.statusCode).Trim() + ": " + resp.body)
        if purpose = "playlist" and resp.statusCode = 401 then
            m.registry.write("device_token", "")
            m.registry.flush()
            m.deviceToken = ""
            startPairing()
        end if
        return
    end if

    data = ParseJson(resp.body)
    if data = invalid then
        if purpose <> "playlist_refresh" then
            showStatus("Invalid JSON from server")
        end if
        return
    end if

    if purpose = "pair_start" then
        m.pairCode = data.code
        m.phase = "pair_poll"
        m.codeLabel.text = m.pairCode
        showStatus("Enter this code on the companion site")
        m.hintLabel.text = "Open " + m.apiBaseUrl + "/link" + Chr(10) + "Sign in, Link Roku, enter code"
        m.pollTimer.control = "start"
        return
    end if

    if purpose = "pair_poll" then
        if data.status = "linked" and data.deviceToken <> invalid then
            m.pollTimer.control = "stop"
            m.deviceToken = data.deviceToken
            m.registry.write("device_token", m.deviceToken)
            m.registry.flush()
            m.codeLabel.text = ""
            m.hintLabel.text = ""
            fetchPlaylist(false)
        else if data.status = "expired" then
            m.pollTimer.control = "stop"
            showStatus("Pairing code expired. Press OK to retry.")
            m.phase = "pair_expired"
        end if
        return
    end if

    if purpose = "playlist_refresh" then
        newUpdated = ""
        if data.updatedAt <> invalid then
            newUpdated = data.updatedAt
        end if
        if newUpdated <> "" and newUpdated <> m.playlistUpdatedAt then
            applyPlaylist(data, true)
        end if
        return
    end if

    if purpose = "playlist" then
        applyPlaylist(data, true)
    end if
end sub

sub hideMedia()
    m.awaitingPhoto = false
    m.photoLoadTimer.control = "stop"
    m.preloadTimer.control = "stop"
    m.fadeAnim.control = "stop"
    m.kenBurnsAnim.control = "stop"
    m.photoA.visible = false
    m.photoB.visible = false
    m.photoA.opacity = 0
    m.photoB.opacity = 0
    m.photoA.scale = [1.0, 1.0]
    m.photoB.scale = [1.0, 1.0]
    m.videoPlayer.control = "stop"
    m.videoPlayer.visible = false
    m.slideTimer.control = "stop"
    if m.bufferTimer <> invalid then
        m.bufferTimer.control = "stop"
    end if
end sub

sub frontPoster() as object
    if m.frontIsA then
        return m.photoA
    end if
    return m.photoB
end sub

sub backPoster() as object
    if m.frontIsA then
        return m.photoB
    end if
    return m.photoA
end sub

sub startKenBurns(target as object)
    m.kenBurnsAnim.control = "stop"
    target.scale = [1.0, 1.0]
    m.kenBurnsScale.fieldToInterp = target.id + ".scale"
    m.kenBurnsAnim.duration = m.photoDwellSeconds
    m.kenBurnsAnim.control = "start"
end sub

sub playPhoto(url as string)
    m.slideTimer.control = "stop"
    m.preloadTimer.control = "stop"
    m.awaitingPhoto = false
    back = backPoster()

    ' The current photo stays on screen until this one has loaded.
    if m.fadeAnim.state = "running" then
        m.fadeAnim.control = "finish"
    end if
    back.opacity = 0
    back.scale = [1.0, 1.0]
    back.visible = true

    if back.uri <> url or back.loadStatus = "failed" then
        back.uri = ""
        back.uri = url
    end if

    m.awaitingPhoto = true
    if back.loadStatus = "ready" then
        revealPhoto()
    else
        m.photoLoadTimer.control = "start"
    end if
end sub

sub onPhotoLoadStatus()
    if not m.awaitingPhoto then
        return
    end if
    status = backPoster().loadStatus
    if status = "ready" then
        revealPhoto()
    else if status = "failed" then
        skipPhoto()
    end if
end sub

sub onPhotoLoadTimeout()
    if m.awaitingPhoto then
        skipPhoto()
    end if
end sub

' Move on shortly; the pause avoids racing through the playlist if the server is down.
sub skipPhoto()
    m.awaitingPhoto = false
    m.photoLoadTimer.control = "stop"
    m.slideTimer.duration = 2
    m.slideTimer.control = "start"
end sub

sub onPreloadTimer()
    if m.phase <> "slideshow" or m.awaitingPhoto then
        return
    end if
    prepareUpcomingVideos()
    nextItem = m.playlist[(m.index + 1) mod m.playlist.Count()]
    if nextItem = invalid or LCase(nextItem.type) = "video" then
        return
    end if
    back = backPoster()
    back.opacity = 0
    back.visible = true
    back.uri = nextItem.url
end sub

' Google can take 15 seconds or more to build the version of a video that Roku
' can play, so ask the server for upcoming videos several slides early.
sub prepareUpcomingVideos()
    for offset = 1 to 6
        item = m.playlist[(m.index + offset) mod m.playlist.Count()]
        if item <> invalid and LCase(item.type) = "video" and m.preparedVideos[item.id] = invalid then
            m.preparedVideos[item.id] = true
            task = CreateObject("roSGNode", "HttpTask")
            task.method = "HEAD"
            task.url = item.url
            task.control = "RUN"
            ' Hold a reference so the task isn't collected before it finishes.
            m.prepareTasks.Push(task)
            if m.prepareTasks.Count() > 8 then
                m.prepareTasks.Shift()
            end if
        end if
    end for
end sub

sub revealPhoto()
    m.awaitingPhoto = false
    m.photoLoadTimer.control = "stop"
    showChrome(false)
    front = frontPoster()
    back = backPoster()

    if front.visible = true and front.opacity > 0.05 then
        m.fadeOutInterp.fieldToInterp = front.id + ".opacity"
        m.fadeInInterp.fieldToInterp = back.id + ".opacity"
        m.fadeAnim.control = "start"
    else
        front.visible = false
        front.opacity = 0
        back.opacity = 1
    end if

    m.frontIsA = not m.frontIsA
    startKenBurns(back)

    m.top.setFocus(true)
    m.slideTimer.duration = m.photoDwellSeconds
    m.slideTimer.control = "start"
    m.preloadTimer.control = "start"
end sub

sub playCurrent()
    if m.playlist = invalid or m.playlist.Count() = 0 then
        return
    end if

    item = m.playlist[m.index]
    if item = invalid then
        return
    end if

    itemType = LCase(item.type)
    if itemType = "video" then
        hideMedia()
        showChrome(false)
        content = CreateObject("roSGNode", "ContentNode")
        content.url = item.url
        content.title = item.filename
        content.streamformat = "mp4"
        m.videoPlayer.content = content
        m.videoFailed = false
        m.videoPlayer.visible = true
        m.videoPlayer.setFocus(true)
        m.videoPlayer.control = "play"
        m.bufferTimer.duration = 90
        m.bufferTimer.control = "start"
    else
        m.videoPlayer.control = "stop"
        m.videoPlayer.visible = false
        playPhoto(item.url)
    end if
end sub

sub advance()
    if m.playlist = invalid or m.playlist.Count() = 0 then
        return
    end if
    m.index = (m.index + 1) mod m.playlist.Count()
    playCurrent()
end sub

sub onSlideTimer()
    advance()
end sub

sub onBufferTimeout()
    if m.phase = "slideshow" and m.videoPlayer.visible = true then
        state = m.videoPlayer.state
        if state = "buffering" or state = "none" or state = "opening" then
            advance()
        end if
    end if
end sub

sub onVideoState()
    state = m.videoPlayer.state
    if state = "playing" then
        showChrome(false)
        if m.bufferTimer <> invalid then
            m.bufferTimer.control = "stop"
        end if
        m.preloadTimer.control = "start"
    else if state = "finished" or state = "error" then
        if state = "error" then
            print "Video error "; m.videoPlayer.errorCode; " "; m.videoPlayer.errorMsg; " ("; m.videoPlayer.content.title; ")"
        end if
        if m.bufferTimer <> invalid then
            m.bufferTimer.control = "stop"
        end if
        ' A failed video reports "error" and then "finished"; advance only once.
        if state = "error" then
            m.videoFailed = true
            m.slideTimer.duration = 1
            m.slideTimer.control = "start"
        else if not m.videoFailed then
            advance()
        end if
    end if
end sub

function onKeyEvent(key as string, press as boolean) as boolean
    if not press then
        return false
    end if

    if key = "OK" or key = "play" then
        if m.phase = "pair_expired" or m.phase = "empty" then
            if m.deviceToken <> invalid and m.deviceToken <> "" then
                fetchPlaylist(false)
            else
                startPairing()
            end if
            return true
        end if
        if m.phase = "slideshow" then
            advance()
            return true
        end if
    end if

    if key = "right" and m.phase = "slideshow" then
        advance()
        return true
    end if

    if key = "left" and m.phase = "slideshow" then
        if m.playlist <> invalid and m.playlist.Count() > 0 then
            m.index = m.index - 1
            if m.index < 0 then
                m.index = m.playlist.Count() - 1
            end if
            playCurrent()
        end if
        return true
    end if

    if key = "replay" or key = "info" then
        if m.deviceToken <> invalid and m.deviceToken <> "" then
            hideMedia()
            fetchPlaylist(false)
            return true
        end if
    end if

    if key = "options" then
        m.refreshTimer.control = "stop"
        m.registry.write("device_token", "")
        m.registry.flush()
        m.deviceToken = ""
        hideMedia()
        startPairing()
        return true
    end if

    return false
end function
