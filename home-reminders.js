
// ============================================
// MEMORA HOMEPAGE - GOOGLE CALENDAR REMINDERS
// ============================================

const remindersList = document.getElementById('reminders-list');

// Only run on pages containing the reminders section
if (remindersList) {
    loadHomepageReminders();
}


// ============================================
// LOAD UPCOMING GOOGLE CALENDAR EVENTS
// ============================================

async function loadHomepageReminders() {

    try {

        remindersList.textContent = 'Loading your appointments...';

        // Get the current Supabase session
        const {
            data: { session },
            error: sessionError
        } = await window.supabaseClient.auth.getSession();

        if (sessionError) {
            throw new Error('Could not verify your login.');
        }

        if (!session) {
            remindersList.textContent =
                'Please log in to view your appointments.';

            return;
        }

        // Retrieve events happening today
        const now = new Date();

        // Start of today
        const today = new Date(now);
        today.setHours(0, 0, 0, 0);

        // Start of tomorrow
        const tomorrow = new Date(today);
        tomorrow.setDate(tomorrow.getDate() + 1);

        const timeMin = today.toISOString();
        const timeMax = tomorrow.toISOString();

        // Construct Google Calendar Edge Function URL
        const calendarUrl =
            `${window.SUPABASE_URL}/functions/v1/google-calendar` +
            `?timeMin=${encodeURIComponent(timeMin)}` +
            `&timeMax=${encodeURIComponent(timeMax)}`;

        // Request events from Supabase
        const response = await fetch(calendarUrl, {
            method: 'GET',

            headers: {
                'apikey': window.SUPABASE_PUBLISHABLE_KEY,

                'Authorization': `Bearer ${session.access_token}`
            }
        });

        const result = await response.json();

        if (!response.ok) {

            if (
                result.error === 'Google Calendar is not connected'
            ) {
                remindersList.innerHTML = `
                    <div style="
                        padding: 16px 20px;
                        background: rgba(255, 255, 255, 0.55);
                        border-radius: 14px;
                        color: #26302B;
                        font-family: 'Inter', sans-serif;
                    ">
                        <div style="font-size: 15px; margin-bottom: 10px;">
                            Connect Google Calendar to see your appointments.
                        </div>

                        <a href="calendar.html"
                            style="
                                color: #44695C;
                                font-weight: 600;
                                text-decoration: underline;
                            ">
                            Connect Google Calendar →
                        </a>
                    </div>
                `;

                return;
            }

            throw new Error(
                result.error || 'Could not load appointments.'
            );
        }

        // Display the returned events
        displayHomepageReminders(result.events || []);

    } catch (error) {

        console.error(
            'Homepage calendar error:',
            error
        );

        showReminderMessage(
            'Unable to load your appointments. Please try again later.'
        );
    }
}


// ============================================
// DISPLAY APPOINTMENTS
// ============================================

function displayHomepageReminders(events) {

    remindersList.innerHTML = '';

    // Display only today's events and remove cancelled events
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);

    const todaysEvents = events.filter(event => {

        if (event.status === 'cancelled' || !event.start) {
            return false;
        }

        const eventDate = event.start.dateTime
            ? new Date(event.start.dateTime)
            : new Date(`${event.start.date}T00:00:00`);

        return eventDate >= today && eventDate < tomorrow;
    });

    if (todaysEvents.length === 0) {

        showReminderMessage(
            'You have no events scheduled for today.'
        );

        return;
    }

    // Display each appointment
    todaysEvents.forEach(event => {

        const reminder = document.createElement('div');

        reminder.style.cssText = `
            padding: 16px 20px;
            background: rgba(255, 255, 255, 0.55);
            border-radius: 14px;
            color: #26302B;
            font-family: 'Inter', sans-serif;
        `;

        const title = document.createElement('div');

        title.style.cssText = `
            font-size: 16px;
            font-weight: 600;
        `;

        title.textContent =
            event.summary || 'Untitled appointment';

        const dateTime = document.createElement('div');

        dateTime.style.cssText = `
            margin-top: 6px;
            font-size: 14px;
            color: #59675F;
        `;

        dateTime.textContent = formatAppointmentDate(event);

        reminder.appendChild(title);
        reminder.appendChild(dateTime);

        remindersList.appendChild(reminder);

    });

}


// ============================================
// FORMAT APPOINTMENT DATE AND TIME
// ============================================

function formatAppointmentDate(event) {

    const start = event.start;

    if (!start) {
        return 'Date unavailable';
    }

    let appointmentDate;
    let timeText;

    if (start.dateTime) {

        appointmentDate = new Date(start.dateTime);

        timeText = appointmentDate.toLocaleTimeString(
            'en-US',
            {
                hour: 'numeric',
                minute: '2-digit'
            }
        );

    } else if (start.date) {

        // All-day events
        appointmentDate = new Date(
            `${start.date}T12:00:00`
        );

        timeText = 'All day';

    } else {

        return 'Date unavailable';
    }

    const dateText = appointmentDate.toLocaleDateString(
        'en-US',
        {
            weekday: 'short',
            month: 'short',
            day: 'numeric'
        }
    );

    return `${dateText} · ${timeText}`;
}


// ============================================
// DISPLAY STATUS MESSAGES
// ============================================

function showReminderMessage(message) {

    remindersList.innerHTML = '';

    const messageElement = document.createElement('div');

    messageElement.style.cssText = `
        padding: 16px 20px;
        background: rgba(255, 255, 255, 0.55);
        border-radius: 14px;
        color: #26302B;
        font-size: 15px;
        font-family: 'Inter', sans-serif;
        line-height: 24px;
    `;

    messageElement.textContent = message;

    remindersList.appendChild(messageElement);

}
