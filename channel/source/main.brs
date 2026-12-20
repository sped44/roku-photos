sub Main(args as dynamic)
    screen = CreateObject("roSGScreen")
    m.port = CreateObject("roMessagePort")
    screen.setMessagePort(m.port)

    scene = screen.CreateScene("MainScene")
    screen.show()

    ' Optional deep-link / launch arg override: apiBaseUrl
    if args <> invalid and type(args) = "roAssociativeArray" then
        if args.apiBaseUrl <> invalid and args.apiBaseUrl <> "" then
            scene.apiBaseUrl = args.apiBaseUrl
        end if
    end if

    appManager = CreateObject("roAppManager")
    while true
        msg = wait(30000, m.port)
        if scene.keepAwake = true then
            ' Counts as a remote key press, which resets the screensaver timer.
            appManager.UpdateLastKeyPressTime()
        end if
        msgType = type(msg)
        if msgType = "roSGScreenEvent" then
            if msg.isScreenClosed() then
                return
            end if
        end if
    end while
end sub
