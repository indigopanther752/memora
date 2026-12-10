
// ============================================
// MEMORA - GOOGLE CALENDAR INTEGRATION
// ============================================

// IMPORTANT:
// calendar.html must initialize window.supabaseClient
// before this file is loaded.

const supabaseClient = window.supabaseClient;

// HTML elements
const connectGoogleBtn = document.getElementById('connectGoogle');
const calendarStatus = document.getElementById('calendarStatus');
const calendarDisplay = document.getElementById('calendarDisplay');

// ============================================
// DISPLAY STATUS MESSAGES
// ============================================

function showStatus(message, type = 'info') {
    if (!calendarStatus) return;

    calendarStatus.textContent = message;
    calendarStatus.className = `calendar-status ${type}`;
}

// ============================================
// CHECK SUPABASE LOGIN
// ============================================

async function getCurrentUser() {
    const {
        data: { session },
        error
    } = await supabaseClient.auth.getSession();

    if (error) {
        throw new Error('Could not verify your login session.');
    }

    if (!session) {
        window.location.href = 'login.html';
        return null;
    }

    return session;
}

// ============================================
// HANDLE GOOGLE OAUTH RETURN
// ============================================

function checkGoogleCallback() {
    const params = new URLSearchParams(window.location.search);

    const googleStatus = params.get('google_calendar');

    if (googleStatus === 'connected') {
        showStatus(
            'Google Calendar connected successfully!',
            'success'
        );

        // Remove callback parameter from browser URL
        window.history.replaceState(
            {},
            document.title,
            window.location.pathname
        );

        return true;
    }

    if (googleStatus === 'denied') {
        showStatus(
            'Google Calendar authorization was cancelled.',
            'error'
        );

        window.history.replaceState(
            {},
            document.title,
            window.location.pathname
        );

        return false;
    }

    return false;
}

// ============================================
// CONNECT GOOGLE CALENDAR
// ============================================

async function connectGoogleCalendar() {
    try {
        showStatus('Connecting to Google...', 'info');

        connectGoogleBtn.disabled = true;

        // Verify the user is logged in
        const session = await getCurrentUser();

        if (!session) return;

        // Call the google-auth Edge Function
        const { data, error } =
            await supabaseClient.functions.invoke(
                'google-auth',
                {
                    method: 'POST',
                    body: {}
                }
            );

        if (error) {
            console.error('Google authentication error:', error);
            throw new Error(
                'Could not start Google authentication. Please try again.'
            );
        }

        if (!data || !data.url) {
            throw new Error(
                'Google authorization URL was not returned.'
            );
        }

        // Redirect to Google's authorization page
        window.location.href = data.url;

    } catch (error) {
        console.error('Connection error:', error);

        showStatus(
            error.message || 'Could not connect Google Calendar.',
            'error'
        );

        connectGoogleBtn.disabled = false;
    }
}

// ============================================
// RETRIEVE GOOGLE CALENDAR EVENTS
// ============================================

async function loadCalendarEvents() {
    try {
        showStatus('Loading your calendar events...', 'info');

        const session = await getCurrentUser();

        if (!session) return;

        const timeMin = new Date().toISOString();

        const calendarUrl =
            `${SUPABASE_URL}/functions/v1/google-calendar` +
            `?timeMin=${encodeURIComponent(timeMin)}`;

        const response = await fetch(calendarUrl, {
            method: 'GET',
            headers: {
                'apikey': SUPABASE_PUBLISHABLE_KEY,
                'Authorization': `Bearer ${session.access_token}`
            }
        });

        const result = await response.json();

        if (!response.ok) {
            if (result.reconnectRequired) {
                showStatus(
                    'Your Google authorization needs attention. Please reconnect your account.',
                    'error'
                );

                return;
            }

            if (response.status === 404) {
                throw new Error(
                    'Google Calendar is not connected yet.'
                );
            }

            throw new Error(
                result.error || 'Could not retrieve calendar events.'
            );
        }

        displayCalendarEvents(
            result.events || [],
            result.calendar || 'Google Calendar',
            result.timeZone || 'UTC'
        );

        showStatus(
            `Successfully loaded ${result.events.length} calendar events.`,
            'success'
        );

    } catch (error) {
        console.error('Calendar loading error:', error);

        showStatus(
            error.message || 'Could not load calendar events.',
            'error'
        );
    }
}

// ============================================
// DISPLAY CALENDAR EVENTS
// ============================================

function displayCalendarEvents(events, calendarName, timeZone) {
    calendarDisplay.innerHTML = '';

    const heading = document.createElement('h2');
    heading.textContent = calendarName;

    calendarDisplay.appendChild(heading);

    if (events.length === 0) {
        const emptyMessage = document.createElement('p');

        emptyMessage.textContent =
            'You have no upcoming calendar events.';

        calendarDisplay.appendChild(emptyMessage);
        return;
    }

    // Sort events by start time
    const sortedEvents = [...events].sort((a, b) => {
        const startA = a.start?.dateTime || a.start?.date;
        const startB = b.start?.dateTime || b.start?.date;

        return new Date(startA) - new Date(startB);
    });

    sortedEvents.forEach(event => {
        const eventCard = document.createElement('div');
        eventCard.className = 'calendar-event';

        // Event title
        const title = document.createElement('h3');
        title.textContent = event.summary || 'Untitled event';

        // Event date and time
        const dateTime = document.createElement('p');

        const startValue =
            event.start?.dateTime || event.start?.date;

        const endValue =
            event.end?.dateTime || event.end?.date;

        const isAllDay = !event.start?.dateTime;

        
        let startFormatted;
        let endFormatted;

        if (isAllDay) {

        // Preserve Google Calendar's original calendar dates.
        // Do not convert all-day dates through UTC.

        const formatAllDayDate = (dateString) => {
            const [year, month, day] = dateString
                .split('-')
                .map(Number);

            const localDate = new Date(year, month - 1, day);

            return localDate.toLocaleDateString('en-US', {
                year: 'numeric',
                month: 'long',
                day: 'numeric'
            });
        };

        startFormatted = formatAllDayDate(startValue);

        // Google Calendar's all-day end date is exclusive.
        const [endYear, endMonth, endDay] = endValue
            .split('-')
            .map(Number);

        const inclusiveEndDate = new Date(
            endYear,
            endMonth - 1,
            endDay - 1
        );

        endFormatted = formatAllDayDate(
        `${inclusiveEndDate.getFullYear()}-${String(inclusiveEndDate.getMonth() + 1).padStart(2, '0')}-${String(inclusiveEndDate.getDate()).padStart(2, '0')}`
        );

        } else {

        // Keep existing timezone handling for timed events.
        const formatOptions = {
            year: 'numeric',
            month: 'long',
            day: 'numeric',
            hour: 'numeric',
            minute: '2-digit',
            timeZone: timeZone
        };

        const startDate = new Date(startValue);
        const endDate = new Date(endValue);

        startFormatted = startDate.toLocaleString(
            'en-US',
            formatOptions
        );

        endFormatted = endDate.toLocaleString(
            'en-US',
            formatOptions
        );
    }


        dateTime.textContent = isAllDay
            ? startFormatted === endFormatted
                ? `All day · ${startFormatted}`
                : `All day · ${startFormatted} – ${endFormatted}`
            : `${startFormatted} – ${endFormatted}`;

        eventCard.appendChild(title);
        eventCard.appendChild(dateTime);

        // Event location (if available)
        if (event.location) {
            const location = document.createElement('p');
            location.textContent = `Location: ${event.location}`;

            eventCard.appendChild(location);
        }

        calendarDisplay.appendChild(eventCard);
    });
}

// ============================================
// INITIALIZE CALENDAR PAGE
// ============================================


async function initializeCalendar() {
    if (!supabaseClient) {
        showStatus(
            'Supabase has not been initialized. Please check calendar.html.',
            'error'
        );
        return;
    }

    try {
        const session = await getCurrentUser();

        if (!session) return;

        const params = new URLSearchParams(window.location.search);
        const googleStatus = params.get('google_calendar');

        // Handle the Google authorization response
        checkGoogleCallback();

        // If authorization was denied, don't load events
        if (googleStatus === 'denied') return;

        // Load events both after connecting and on future visits
        await loadCalendarEvents();

    } catch (error) {
        console.error('Calendar initialization error:', error);

        showStatus(
            error.message || 'Could not initialize your calendar.',
            'error'
        );
    }
}


// ============================================
// EVENT LISTENERS
// ============================================

connectGoogleBtn?.addEventListener(
    'click',
    connectGoogleCalendar
);

// Start the calendar page
initializeCalendar();
