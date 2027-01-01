package com.getinfinitary.app.journeys

import android.graphics.Rect
import android.os.Build
import android.os.SystemClock
import android.view.KeyEvent
import android.view.accessibility.AccessibilityNodeInfo
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.uiautomator.By
import androidx.test.uiautomator.BySelector
import androidx.test.uiautomator.UiObject2
import androidx.test.uiautomator.Until
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import org.junit.runner.RunWith

/**
 * The `subscriptions` part (scripts/android-test-plan.ts), what the iPhone's `testSubscriptionsFromThePhone` checks: with
 * no computer window open, a person connects their computer's first subscription from the phone, adds more, signs in
 * again, renames, pauses and removes them.
 *
 * Data: a test home with no subscription, whose providers are stand-ins (tests/helpers/phoneSignIns.ts), so nobody signs
 * in to anything real; the emulator's screen lock PIN stands in for a person's. Completion: Home leads with the first
 * choices and its message box takes nothing; with no screen lock, or a question backed out of, the computer is asked
 * nothing; a code that ran out, a refusal, a cancel and a computer out of reach each say what happened and leave a way
 * on; Claude's install comes first and a Mac nobody is logged in to says so; the computer's accounts are what each step
 * says; a lapsed account's card opens that account's sign-in and offers the other; a computer without this change is
 * named as the one to update.
 */
@RunWith(AndroidJUnit4::class)
class SubscriptionsJourney : SecretsJourney() {
    @Test fun connectsAndManagesSubscriptions() {
        launchFresh()
        join()
        home("empty-cards")
        says("connect-title", "Connect a subscription to begin", 20_000)
        says("connect-line", "Your first mate on Test Mac mini needs one to answer you.")
        val box = requireVisible(By.res("message-input"), "the message box")
        assertEquals("Connect a subscription first", box.hint)
        assertFalse("The box takes nothing before there is a subscription to answer", box.isEnabled)
        for (provider in listOf(CODEX, CLAUDE, GROK)) scrolledTo(choice(provider), provider)
        scrolledTo(By.res("connect-title"), "Home's heading")
        looks("subscriptions-home", "connect-title")

        // No screen lock: the phone refuses before anything is asked of the computer.
        choose(CODEX)
        says("sign-in-problem", "Set a passcode on this phone or tablet first.")
        assertEquals(emptyList<String>(), asked())
        picture("subscriptions-no-lock")
        closeSteps()

        setScreenLock()
        choose(CODEX)
        cancelScreenLock()
        says("sign-in-problem", "Not confirmed. Nothing was changed.")
        assertEquals(emptyList<String>(), asked())
        picture("subscriptions-not-confirmed")
        closeSteps()

        firstSubscription()
        claudeAndKeys()
        manageAccounts()
        lapsedAccount()

        home("subscriptions-older-home")
        openIntelligence()
        if (!waitForGone(By.res("intelligence-add"), OUT_OF_REACH_MS)) fail("An older computer still offers a sign-in from here\n${dump()}")
        val foot = settingsReveal(By.res("intelligence-foot").text("Update Infinitary on Test Mac mini to make changes."), "which one to update", 40_000)
        assertTrue(foot.text, foot.text.contains("Test Mac mini"))
        picture("subscriptions-older-computer")
    }

    /**
     * A code that runs out, one the provider refuses, one left with Cancel, then the first subscription itself, whose
     * computer goes out of reach while the code is up.
     */
    private fun firstSubscription() {
        home("sign-ins-short-code")
        choose(GROK)
        confirm()
        says("sign-in-code", "WXYZ-7731")
        says("sign-in-problem", "The code expired.")
        scrolledTo(By.res("sign-in-retry").hasDescendant(By.text("Get a new code")), "a way to a new code")
        picture("subscriptions-code-expired")

        // The page its code is typed on opens over the app, with the code copied. Nothing answers at this one.
        home("sign-ins-local-page")
        press("retry")
        confirm()
        says("sign-in-code", "WXYZ-7731")
        press("copy-open")
        returnToApp()
        says("sign-in-code", "WXYZ-7731")
        home("sign-ins-refuse")
        scrolledTo(By.res("sign-in-problem"), "that the sign-in was refused", 20_000)
        assertFalse("A refused code is gone", exists(By.res("sign-in-code")))
        closeSteps()

        choose(CODEX)
        confirm()
        says("sign-in-code", "PHNE-4821")
        press("cancel")
        if (!waitForGone(By.res("sign-in-code"), 20_000)) fail("The code stayed after Cancel\n${dump()}")
        eventually("The computer never heard Cancel", 20_000) { asked().lastOrNull() == "inf:auth:cancel" }
        home("sign-ins-approve")
        assertEquals("A sign-in left with Cancel adds nothing", emptyList<String>(), providers())
        closeSteps()

        choose(CODEX)
        confirm()
        says("sign-in-code", "PHNE-4821")
        scrolledTo(By.textStartsWith("Waiting for openai.com"), "what the sign-in waits for")
        says("sign-in-foot", "Test Mac mini finishes the sign-in and keeps it. This phone keeps nothing.")
        looks("subscriptions-code", "sign-in-code")
        home("offline")
        if (!waitForGone(By.res("sign-in-code"), OUT_OF_REACH_MS)) fail("The code stayed with the computer out of reach\n${dump()}")
        says("sign-in-line-0", "Test Mac mini is out of reach.")
        picture("subscriptions-out-of-reach")
        // Approved while the phone is away: the computer finishes, and the phone reads how it ended.
        home("sign-ins-approve")
        home("online")
        connected()
        picture("subscriptions-connected")
        press("done")
        if (!waitForGone(By.res("connect-title"), 20_000)) fail("Home still asks for a first subscription\n${dump()}")
        eventually("The box never took a message again", 20_000) { device.findObject(By.res("message-input"))?.isEnabled }
        assertEquals(listOf(CODEX), providers())
        assertEquals("Each add had its own yes", 4, asked().count { it == "inf:accounts:add" })
    }

    /**
     * From Settings, Intelligence: Antigravity's missing program, Claude's client installed, a Mac nobody is logged in to
     * and the code its page shows, then a typed key.
     */
    private fun claudeAndKeys() {
        openIntelligence()
        addAnother("google-antigravity")
        scrolledTo(By.res("sign-in-command"), "the line to run for Antigravity", 20_000)
        picture("subscriptions-antigravity")
        closeSteps()

        addAnother(CLAUDE)
        says("sign-in-line-0", "Test Mac mini needs Claude Code before you can sign in to Claude.")
        picture("subscriptions-claude-install")
        home("sign-ins-nobody-logged-in")
        press("install")
        scrolledTo(By.res("sign-in-go"), "Continue, once Claude Code is there", 60_000)
        press("go")
        confirm()
        says("sign-in-problem", "Nobody is logged in to that Mac, so macOS keeps its keychain locked.", 30_000)
        scrolledTo(By.res("sign-in-another"), "a way to another subscription")
        looks("subscriptions-claude-locked", "sign-in-problem")

        home("sign-ins-logged-in")
        press("retry")
        confirm()
        scrolledTo(By.res("sign-in-field"), "the field Claude's code goes in", 30_000)
        scrolledTo(By.res("sign-in-open"), "Claude's page")
        looks("subscriptions-claude-code", "sign-in-field")
        enter("phone-claude-code#state")
        connected()
        press("done")

        addAnother(OPENROUTER)
        confirm()
        scrolledTo(By.res("sign-in-field"), "the field the key goes in", 20_000)
        picture("subscriptions-key")
        enter("invented-phone-key")
        connected()
        press("done")
        for (typed in listOf("phone-claude-code#state", "invented-phone-key")) {
            assertEquals("The phone saves nothing typed into a sign-in", "", device.executeShellCommand("run-as $PACKAGE grep -rlF $typed .").trim())
        }
        assertTrue("The app's own files were read", device.executeShellCommand("run-as $PACKAGE ls").contains("files"))
        assertEquals(listOf(CODEX, CLAUDE, OPENROUTER), providers())
    }

    /** Rename, Pause, Resume and Disconnect, each pressed on the phone and read back from the computer. */
    private fun manageAccounts() {
        openAccount(OPENROUTER)
        picture("subscriptions-manage")
        press("rename")
        enter("Side project")
        says("sign-in-title", "Side project", 20_000)
        press("pause")
        scrolledTo(By.res("sign-in-resume"), "Resume, once paused", 20_000)
        assertEquals("Side project", account(OPENROUTER)?.getString("label"))
        assertEquals(false, account(OPENROUTER)?.getBoolean("enabled"))
        press("resume")
        scrolledTo(By.res("sign-in-pause"), "Pause, once resumed", 20_000)
        assertEquals(true, account(OPENROUTER)?.getBoolean("enabled"))
        closeSteps()
        manageByKeyboard()

        openAccount(CLAUDE)
        press("remove")
        scrolledTo(By.res("sign-in-remove-yes"), "the question before disconnecting")
        picture("subscriptions-remove")
        press("remove-yes")
        confirm()
        if (!waitForGone(By.res("sign-in-title"), 20_000)) fail("The steps stayed after disconnecting\n${dump()}")
        assertNull("Disconnected on the computer", account(CLAUDE))
        back()
        if (waitFor(By.res("settings-button"), 5_000) == null) back()
        requireVisible(By.res("settings-button"), "Home, once Settings closed")
    }

    /** The same row and steps from a hardware keyboard alone: Tab reaches each, the step's own field included. */
    private fun manageByKeyboard() {
        pressByKeyboard("intelligence-account-${account(OPENROUTER)?.getString("id")}")
        requireVisible(By.res("sign-in-pause"), "the account's steps, by keyboard", 20_000)
        pressByKeyboard("sign-in-pause")
        requireVisible(By.res("sign-in-resume"), "Resume, once paused by keyboard", 20_000)
        assertEquals(false, account(OPENROUTER)?.getBoolean("enabled"))
        tabTo("sign-in-resume")
        picture("subscriptions-keyboard")
        device.pressKeyCode(KeyEvent.KEYCODE_ENTER)
        requireVisible(By.res("sign-in-pause"), "Pause, once resumed by keyboard", 20_000)
        pressByKeyboard("sign-in-rename")
        requireVisible(By.res("sign-in-field"), "the name's field, by keyboard", 20_000)
        tabTo("sign-in-field")
        device.pressKeyCode(KeyEvent.KEYCODE_MOVE_END)
        device.pressKeyCode(KeyEvent.KEYCODE_S)
        device.pressKeyCode(KeyEvent.KEYCODE_ENTER)
        says("sign-in-title", "Side projects")
        assertEquals("Side projects", account(OPENROUTER)?.getString("label"))
        assertEquals(true, account(OPENROUTER)?.getBoolean("enabled"))
        device.pressKeyCode(KeyEvent.KEYCODE_ESCAPE)
        if (!waitForGone(By.res("sign-in-title"), 10_000)) fail("The steps stayed after Escape\n${dump()}")
    }

    private fun pressByKeyboard(tag: String) {
        tabTo(tag)
        device.pressKeyCode(KeyEvent.KEYCODE_ENTER)
    }

    private fun tabTo(tag: String) {
        repeat(20) {
            // A stop a key scrolled into view can be missing from the cached nodes.
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) instrumentation.uiAutomation.clearCache()
            if (waitFor(By.res(tag).focused(true), 500) != null) return
            device.pressKeyCode(KeyEvent.KEYCODE_TAB)
            CardNodes.awaitSettled()
        }
        fail("Tab never reached $tag\n${dump()}")
    }

    /** The first mate's own card about a lapsed sign-in: Sign in opens that account's steps, and Move offers the other. */
    private fun lapsedAccount() {
        home("sign-ins-lapse")
        requireVisible(By.res("card-title"), "the card about the lapsed sign-in", 20_000)
        waitForShownBodyRevealed()
        waitUntilEnabled(By.res("card-action-sign-in"), "Sign in")
        requireVisible(By.res("card-action-move-flagship"), "the other subscription")
        picture("subscriptions-lapsed-card")
        val before = asked().size
        reveal("card-action-sign-in").tapWhenStill()
        confirm()
        says("sign-in-code", "PHNE-4821")
        assertEquals("It renews that account and adds none", listOf("inf:accounts:sign-in"), asked().drop(before))
        home("sign-ins-approve")
        connected()
        press("done")
    }

    /**
     * A part of Home's first choices or of the step shown, scrolled to as a person scrolls: on a small phone either can
     * run past the screen, and a row below its view still reads as on screen, where a tap would land on what covers it.
     */
    private fun scrolledTo(selector: BySelector, why: String, timeout: Long = WAIT_MS): UiObject2 {
        val deadline = SystemClock.uptimeMillis() + timeout
        var forward = true
        do {
            val view = scroller()
            val frame = view?.let { node -> Rect().also(node::getBoundsInScreen) }
            val found = waitFor(selector, 500)
            val place = runCatching { found?.visibleBounds }.getOrNull()
            if (found != null && place != null && (frame == null || frame.contains(place.centerX(), place.centerY()))) return found
            if (view != null && !CardNodes.scroll(view, forward)) forward = !forward
        } while (SystemClock.uptimeMillis() < deadline)
        throw AssertionError("Never showed: $why\n${dump()}")
    }

    private fun scroller(): AccessibilityNodeInfo? {
        fun find(node: AccessibilityNodeInfo?): AccessibilityNodeInfo? {
            val name = node?.viewIdResourceName.orEmpty()
            if (name.startsWith("sign-in-step-") || name == "connect-home") return node
            return (0 until (node?.childCount ?: 0)).firstNotNullOfOrNull { find(node?.getChild(it)) }
        }
        // The step's sheet is a window of its own, over Home's.
        val found = instrumentation.uiAutomation.windows.mapNotNull { find(it.root) }
        return found.firstOrNull { it.viewIdResourceName != "connect-home" } ?: found.firstOrNull()
    }

    private fun choose(provider: String) = scrolledTo(choice(provider), provider).tapWhenStill()

    private fun choice(provider: String) = By.res("sign-in-choice-provider:$provider")

    /** The part tagged `tag` once it says `words`. */
    private fun says(tag: String, words: String, timeout: Long = 20_000): UiObject2 = scrolledTo(By.res(tag).textContains(words), "$tag saying \"$words\"", timeout)

    private fun connected() = says("sign-in-title", "is connected on Test Mac mini.", 40_000)

    private fun press(id: String) {
        eventually("$id never took a press", 20_000) { scrolledTo(By.res("sign-in-$id"), id).isEnabled }
        scrolledTo(By.res("sign-in-$id"), id).tapWhenStill()
    }

    /** Fills the step's field through its own set-text action, so no keyboard rises over its button. */
    private fun enter(words: String) {
        withLatest("the step's field", find = { scrolledTo(By.res("sign-in-field"), "the step's field") }) { it.text = words }
        press("send")
    }

    /** Back leaves the steps as Close does; a keyboard still up takes the first. */
    private fun closeSteps() {
        keyboardDownIfUp()
        back()
        if (!waitForGone(By.res("sign-in-title"), 10_000)) fail("The steps stayed after Back\n${dump()}")
    }

    /** The person's own yes, which the computer hears as one request. */
    private fun confirm() {
        val before = asked().size
        answerScreenLock()
        eventually("The computer never heard the request the person confirmed", 30_000) { asked().size > before }
    }

    /** The provider's page opens over the app, and Back brings the app forward; an emulator with no browser opens none. */
    private fun returnToApp() {
        device.wait(Until.gone(By.pkg(PACKAGE).depth(0)), BROWSER_MS)
        repeat(4) {
            if (waitFor(By.res("sign-in-title"), 2_000) != null) return
            back()
        }
        scrolledTo(By.res("sign-in-title"), "the app, back from the provider's page")
    }

    private fun openIntelligence() {
        tap(By.res("settings-button"))
        tapSettingsRow("settings-intelligence")
        requireVisible(By.res("intelligence-summary"), "Intelligence", 20_000)
    }

    private fun addAnother(provider: String) {
        settingsReveal(By.res("intelligence-add"), "Connect another subscription", 20_000)
        tap(By.res("intelligence-add"))
        scrolledTo(By.res("sign-in-title"), "the subscriptions to pick from", 20_000)
        if (!exists(choice(provider))) scrolledTo(MORE, "the other subscriptions").tapWhenStill()
        choose(provider)
    }

    private fun openAccount(provider: String) {
        val row = "intelligence-account-${account(provider)?.getString("id")}"
        settingsReveal(By.res(row), "the $provider account", 20_000)
        tap(By.res(row))
        scrolledTo(By.res("sign-in-remove"), "what this phone may do with it", 20_000)
    }

    private fun looks(name: String, tag: String) {
        picture(name)
        night(true)
        scrolledTo(By.res(tag), "$tag in dark", 20_000)
        picture("$name-dark")
        night(false)
        scrolledTo(By.res(tag), "$tag back in light", 20_000)
    }

    private fun asked(): List<String> = home("sign-ins-state", method = "GET").getJSONArray("asked").strings()

    private fun accounts(): List<JSONObject> = home("sign-ins-state", method = "GET").getJSONArray("accounts").objects()

    private fun providers(): List<String> = accounts().map { it.getString("providerId") }

    private fun account(provider: String): JSONObject? = accounts().firstOrNull { it.getString("providerId") == provider }

    private companion object {
        const val CODEX = "openai-codex"
        const val CLAUDE = "anthropic-claude"
        const val GROK = "xai"
        const val OPENROUTER = "openrouter"
        const val BROWSER_MS = 3_000L
        val MORE = By.res("sign-in-choice-more")
    }
}
