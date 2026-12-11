

// ============================================
// MEMORA - INTERACTIVE GOOGLE CALENDAR
// ============================================

const supabaseClient = window.supabaseClient;

// HTML elements
const connectGoogleBtn = document.getElementById('connectGoogle');
const calendarStatus = document.getElementById('calendarStatus');

const monthYear = document.getElementById('monthYear');
const calendarDays = document.getElementById('calendarDays');

const prevMonthBtn = document.getElementById('prevMonth');
const nextMonthBtn = document.getElementById('nextMonth');
const todayBtn = document.getElementById('todayBtn');

const selectedDateHeading = document.getElementById('selectedDateHeading');
const selectedDayEvents = document.getElementById('selectedDayEvents');

// Calendar state
const today = new Date();

let currentMonth = new Date(
    today.getFullYear(),
    today.getMonth(),
    1
);

let selectedDate = new Date(today);

let calendarEvents = [];
let calendarTimeZone = 'UTC';


// ============================================
// DATE HELPERS
// ============================================

function getDateKey(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');

    return `${year}-${month}-${day}`;
}

function parseDateKey(dateString) {
    const [year, month, day] = dateString.split('-').map(Number);

    return new Date(year, month - 1, day);
}

function formatDate(date) {
    return date.toLocaleDateString('en-US', {
        weekday: 'long',
        month: 'long',
        day: 'numeric',
        year: 'numeric'
    });
}

function getTimedEventDateKey(dateTime) {
    const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: calendarTimeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    }).formatToParts(new Date(dateTime));

    const values = {};

    parts.forEach(part => {
        values[part.type] = part.value;
    });

    return `${values.year}-${values.month}-${values.day}`;
}

function formatEventTime(dateTime) {
    return new Date(dateTime).toLocaleTimeString('en-US', {
        hour: 'numeric',
        minute: '2-digit',
        timeZone: calendarTimeZone
    });
}


// ============================================
// STATUS MESSAGES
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
// GOOGLE CALENDAR CALLBACK
// ============================================

function checkGoogleCallback() {
    const params = new URLSearchParams(window.location.search);
    const googleStatus = params.get('google_calendar');

    if (googleStatus === 'connected') {
        showStatus(
            'Google Calendar connected successfully!',
            'success'
        );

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

        const session = await getCurrentUser();

        if (!session) return;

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
// LOAD EVENTS FOR DISPLAYED MONTH
// ============================================

async function loadCalendarEvents() {
    try {
        showStatus('Loading your calendar events...', 'info');

        const session = await getCurrentUser();

        if (!session) return;

        const monthStart = new Date(
            currentMonth.getFullYear(),
            currentMonth.getMonth(),
            1
        );

        const monthEnd = new Date(
            currentMonth.getFullYear(),
            currentMonth.getMonth() + 1,
            1
        );

        const timeMin = monthStart.toISOString();
        const timeMax = monthEnd.toISOString();

        const calendarUrl =
            `${SUPABASE_URL}/functions/v1/google-calendar` +
            `?timeMin=${encodeURIComponent(timeMin)}` +
            `&timeMax=${encodeURIComponent(timeMax)}`;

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

        calendarEvents = (result.events || []).filter(
            event => event.status !== 'cancelled'
        );

        calendarTimeZone = result.timeZone || 'UTC';

        renderCalendar();
        displaySelectedDayEvents();

        showStatus(
            `Successfully loaded ${calendarEvents.length} events.`,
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
// CHECK WHETHER EVENT OCCURS ON SELECTED DATE
// ============================================

function eventOccursOnDate(event, dateKey) {
    if (!event.start) return false;

    // All-day events
    if (event.start.date) {
        const startDate = event.start.date;
        const endDate = event.end?.date || startDate;

        // Google Calendar end date is exclusive
        return dateKey >= startDate && dateKey < endDate;
    }

    // Timed events
    if (event.start.dateTime) {
        return getTimedEventDateKey(event.start.dateTime) === dateKey;
    }

    return false;
}


// ============================================
// RENDER MONTHLY CALENDAR
// ============================================

function renderCalendar() {
    calendarDays.innerHTML = '';

    monthYear.textContent = currentMonth.toLocaleDateString(
        'en-US',
        {
            month: 'long',
            year: 'numeric'
        }
    );

    const year = currentMonth.getFullYear();
    const month = currentMonth.getMonth();

    const startingDay = new Date(year, month, 1).getDay();

    const daysInMonth = new Date(year, month + 1, 0).getDate();

    const previousMonthDays = new Date(year, month, 0).getDate();

    for (let i = 0; i < 42; i++) {
        let dayNumber;
        let dayDate;
        let isCurrentMonth = true;

        if (i < startingDay) {
            dayNumber = previousMonthDays - startingDay + i + 1;

            dayDate = new Date(year, month - 1, dayNumber);

            isCurrentMonth = false;

        } else if (i >= startingDay + daysInMonth) {
            dayNumber = i - startingDay - daysInMonth + 1;

            dayDate = new Date(year, month + 1, dayNumber);

            isCurrentMonth = false;

        } else {
            dayNumber = i - startingDay + 1;

            dayDate = new Date(year, month, dayNumber);
        }

        const dateKey = getDateKey(dayDate);

        const dayButton = document.createElement('button');

        dayButton.type = 'button';
        dayButton.className = 'calendar-day';
        dayButton.textContent = dayNumber;

        dayButton.setAttribute('aria-label', formatDate(dayDate));

        if (!isCurrentMonth) {
            dayButton.classList.add('other-month');
        }

        if (dateKey === getDateKey(today)) {
            dayButton.classList.add('today');
        }

        if (dateKey === getDateKey(selectedDate)) {
            dayButton.classList.add('selected');
            dayButton.setAttribute('aria-pressed', 'true');
        } else {
            dayButton.setAttribute('aria-pressed', 'false');
        }

        const hasEvents = calendarEvents.some(event =>
            eventOccursOnDate(event, dateKey)
        );

        if (hasEvents) {
            const dot = document.createElement('span');
            dot.className = 'event-dot';
            dayButton.appendChild(dot);
        }

        dayButton.addEventListener('click', () => {
            selectedDate = new Date(dayDate);

            if (!isCurrentMonth) {
                currentMonth = new Date(
                    dayDate.getFullYear(),
                    dayDate.getMonth(),
                    1
                );

                loadCalendarEvents();

            } else {
                renderCalendar();
                displaySelectedDayEvents();
            }
        });

        calendarDays.appendChild(dayButton);
    }
}


// ============================================
// DISPLAY EVENTS FOR SELECTED DATE
// ============================================

function displaySelectedDayEvents() {
    selectedDayEvents.innerHTML = '';

    const selectedKey = getDateKey(selectedDate);

    selectedDateHeading.textContent = formatDate(selectedDate);

    const selectedEvents = calendarEvents.filter(event =>
        eventOccursOnDate(event, selectedKey)
    );

    selectedEvents.sort((a, b) => {
        const startA = a.start.dateTime || a.start.date;
        const startB = b.start.dateTime || b.start.date;

        return startA.localeCompare(startB);
    });

    if (selectedEvents.length === 0) {
        const message = document.createElement('div');

        message.className = 'no-events';

        message.textContent =
            'You have no events scheduled for this day.';

        selectedDayEvents.appendChild(message);

        return;
    }

    selectedEvents.forEach(event => {
        const eventCard = document.createElement('div');

        eventCard.className = 'calendar-event';

        const title = document.createElement('h3');

        title.textContent =
            event.summary || 'Untitled event';

        const type = document.createElement('span');

        type.className = 'event-type';

        type.textContent = event.start.date
            ? 'ALL DAY'
            : 'APPOINTMENT';

        const dateTime = document.createElement('p');

        if (event.start.date) {
            dateTime.textContent = 'All day';

        } else {
            const startTime = formatEventTime(
                event.start.dateTime
            );

            const endTime = event.end?.dateTime
                ? formatEventTime(event.end.dateTime)
                : '';

            dateTime.textContent = endTime
                ? `${startTime} – ${endTime}`
                : startTime;
        }

        eventCard.appendChild(type);
        eventCard.appendChild(title);
        eventCard.appendChild(dateTime);

        if (event.location) {
            const location = document.createElement('p');

            location.textContent = `Location: ${event.location}`;

            eventCard.appendChild(location);
        }

        if (event.description) {
            const description = document.createElement('p');

            description.textContent = event.description;

            eventCard.appendChild(description);
        }

        selectedDayEvents.appendChild(eventCard);
    });
}


// ============================================
// PREVIOUS MONTH
// ============================================

prevMonthBtn.addEventListener('click', () => {
    currentMonth = new Date(
        currentMonth.getFullYear(),
        currentMonth.getMonth() - 1,
        1
    );

    selectedDate = new Date(
        currentMonth.getFullYear(),
        currentMonth.getMonth(),
        1
    );

    loadCalendarEvents();
});


// ============================================
// NEXT MONTH
// ============================================

nextMonthBtn.addEventListener('click', () => {
    currentMonth = new Date(
        currentMonth.getFullYear(),
        currentMonth.getMonth() + 1,
        1
    );

    selectedDate = new Date(
        currentMonth.getFullYear(),
        currentMonth.getMonth(),
        1
    );

    loadCalendarEvents();
});


// ============================================
// TODAY BUTTON
// ============================================

todayBtn.addEventListener('click', () => {
    currentMonth = new Date(
        today.getFullYear(),
        today.getMonth(),
        1
    );

    selectedDate = new Date(today);

    loadCalendarEvents();
});


// ============================================
// INITIALIZE CALENDAR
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

        checkGoogleCallback();

        if (googleStatus === 'denied') return;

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


// Start calendar
initializeCalendar();
