function adhanApp() {
    return {
        currentTime: '--:--:--',
        currentDate: 'Waiting for Location....',
        islamicDate: '',
        locationInfo: 'Detecting Location...',
        prayerTimes: {},
        nextPrayerName: '--',
        countdown: '--:--:--',
        clockInterval: null,
        prayerTimesObj: null,
        coordinates: null,
        adhanTimeout: null,
        scheduledAdhanTime: null,
        showSettings: false,

        settings: {
            method: 'NorthAmerica',
            fajrAngle: 15.0,
            ishaAngle: 15.0,
            selectedAudioIndex: 0
        },

        audioFiles: [
            { name: 'Default Adhan', url: 'adhan.mp3' }
        ],

        init() {
            this.loadSettings();
            this.getLocationAndTimes();
        },

        toggleSettings() {
            this.showSettings = !this.showSettings;
        },

        loadSettings() {
            const savedSettings = localStorage.getItem('adhan_settings');
            if (savedSettings) {
                this.settings = JSON.parse(savedSettings);
            }

            const savedAudio = localStorage.getItem('adhan_audio_files');
            if (savedAudio) {
                this.audioFiles = JSON.parse(savedAudio);
            }
        },

        updateSettings() {
            localStorage.setItem('adhan_settings', JSON.stringify(this.settings));
            // Recalculate prayer times with new settings
            if (this.coordinates) {
                this.calculatePrayerTimes(this.coordinates.latitude, this.coordinates.longitude);
                this.updateNextPrayer(new Date());
            }
        },

        changeAudio() {
            this.updateSettings();
            // Force audio element to reload source
            const audio = document.getElementById('adhanAudio');
            if (audio) {
                audio.load();
            }
        },

        uploadAudio(event) {
            const file = event.target.files[0];
            if (file) {
                const reader = new FileReader();
                reader.onload = (e) => {
                    const newAudio = {
                        name: file.name,
                        url: e.target.result // This will be a base64 data URL
                    };
                    this.audioFiles.push(newAudio);
                    this.settings.selectedAudioIndex = this.audioFiles.length - 1;

                    localStorage.setItem('adhan_audio_files', JSON.stringify(this.audioFiles));
                    this.updateSettings();
                    this.changeAudio();
                };
                reader.readAsDataURL(file);
            }
        },

        startClock() {
            this.updateClock();
            if (!this.clockInterval) {
                this.clockInterval = setInterval(() => this.updateClock(), 1000);
            }
        },

        updateClock() {
            const now = new Date();
            this.currentTime = now.toLocaleTimeString();
            this.currentDate = now.toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });

            // Update Islamic Date
            const options = { day: 'numeric', month: 'long', year: 'numeric' };
            this.islamicDate = new Intl.DateTimeFormat('en-US-u-ca-islamic', options).format(now);

            if (this.prayerTimesObj) {
                this.updateNextPrayer(now);
            }
        },

        updateNextPrayer(now) {
            if (!this.prayerTimesObj) return;

            let next = this.prayerTimesObj.nextPrayer();
            let nextPrayerTime = this.prayerTimesObj.timeForPrayer(next);
            let nextName = '';

            // If next prayer is none (after Isha), it means next is Fajr tomorrow
            if (next === adhan.Prayer.None) {
                const tomorrow = new Date(now);
                tomorrow.setDate(tomorrow.getDate() + 1);

                // Recalculate times for tomorrow to get accurate Fajr time
                const params = this.getCalculationParams();

                const nextDayTimes = new adhan.PrayerTimes(this.coordinates, tomorrow, params);

                nextPrayerTime = nextDayTimes.fajr;
                nextName = 'Fajr';

                // Also update the displayed prayer times list to show tomorrow's times
                this.updatePrayerTimesDisplay(nextDayTimes);
            } else {
                nextName = this.prayerName(next);

                // Ensure we are showing today's times if we are not in the "next day" mode
                // We can check if the current displayed times match today's date
                // But since we don't store the date of the displayed times, let's just re-render today's times
                // This is slightly inefficient but ensures correctness.
                // A better way would be to check if we need to update.

                // However, since updateNextPrayer runs every second, we shouldn't re-render the list every second.
                // We should only update if the list is currently showing tomorrow's times but should be showing today's.
                // Or if the day has changed.

                // For now, let's rely on the fact that calculatePrayerTimes sets the initial state correctly.
                // And the "if (next === adhan.Prayer.None)" block handles the transition to tomorrow.

                // But what if we are past midnight?
                // If we are past midnight, 'now' is a new day.
                // 'prayerTimesObj' was initialized with 'new Date()'.
                // If 'calculatePrayerTimes' hasn't been called since midnight, 'prayerTimesObj' is yesterday.

                // We need to check if 'prayerTimesObj' is stale (i.e., date is not today).
                const prayerDate = this.prayerTimesObj.date;
                if (prayerDate.getDate() !== now.getDate() || prayerDate.getMonth() !== now.getMonth() || prayerDate.getFullYear() !== now.getFullYear()) {
                    // Refresh everything for the new day
                    this.calculatePrayerTimes(this.coordinates.latitude, this.coordinates.longitude);
                    return; // calculatePrayerTimes will reset everything
                }
            }

            this.nextPrayerName = nextName;

            if (nextPrayerTime) {
                const diff = nextPrayerTime - now;

                // Update Countdown Display
                if (diff > 0) {
                    const hours = Math.floor(diff / (1000 * 60 * 60));
                    const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
                    const seconds = Math.floor((diff % (1000 * 60)) / 1000);
                    this.countdown = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
                } else {
                    this.countdown = "00:00:00";
                    // Time has passed, refresh times after a short buffer
                    if (diff < -2000) {
                        this.calculatePrayerTimes(this.coordinates.latitude, this.coordinates.longitude);
                    }
                }

                // Dynamic Adhan Scheduling
                // Check if the target prayer time has changed (or hasn't been scheduled yet)
                if (!this.scheduledAdhanTime || this.scheduledAdhanTime.getTime() !== nextPrayerTime.getTime()) {

                    // Clear any previously scheduled adhan
                    if (this.adhanTimeout) {
                        clearTimeout(this.adhanTimeout);
                        this.adhanTimeout = null;
                    }

                    this.scheduledAdhanTime = nextPrayerTime;

                    // Schedule new adhan if time is in the future
                    if (diff > 0) {
                        // Do not play Adhan for Sunrise
                        if (nextName !== 'Sunrise') {
                            console.log(`Scheduling Adhan for ${nextName} in ${diff}ms`);
                            this.adhanTimeout = setTimeout(() => {
                                this.playAdhan();
                            }, diff);
                        }
                    }
                }
            }
        },

        playAdhan() {
            const audio = document.getElementById('adhanAudio');
            if (audio) {
                audio.play().catch(e => console.log("Audio play failed (user interaction needed first):", e));
            }
        },

        stopAdhan() {
            const audio = document.getElementById('adhanAudio');
            if (audio) {
                audio.pause();
                audio.currentTime = 0;
            }
        },

        testAdhan() {
            this.playAdhan();
        },

        prayerName(prayer) {
            if (prayer === adhan.Prayer.Fajr) return 'Fajr';
            if (prayer === adhan.Prayer.Sunrise) return 'Sunrise';
            if (prayer === adhan.Prayer.Dhuhr) return 'Dhuhr';
            if (prayer === adhan.Prayer.Asr) return 'Asr';
            if (prayer === adhan.Prayer.Maghrib) return 'Maghrib';
            if (prayer === adhan.Prayer.Isha) return 'Isha';
            return 'None';
        },

        async getLocationAndTimes() {
            try {
                let location = JSON.parse(localStorage.getItem('adhan_location'));

                if (!location) {
                    this.locationInfo = "Fetching Location...";
                    const response = await fetch('https://ipapi.co/json/');
                    if (!response.ok) {
                        throw new Error('Network response was not ok');
                    }
                    location = await response.json();
                    localStorage.setItem('adhan_location', JSON.stringify(location));
                }

                this.locationInfo = `${location.city}, ${location.country_name}`;
                this.calculatePrayerTimes(location.latitude, location.longitude);
                this.startClock();
            } catch (error) {
                console.error("Error fetching location:", error);
                let location = JSON.parse(localStorage.getItem('adhan_location'));
                if (location) {
                    this.locationInfo = `${location.city}, ${location.country_name} (Saved)`;
                    this.calculatePrayerTimes(location.latitude, location.longitude);
                    this.startClock();
                } else {
                    this.locationInfo = "Location Unavailable - Clock Stopped";
                }
            }
        },

        getCalculationParams() {
            let params;
            switch (this.settings.method) {
                case 'MuslimWorldLeague': params = adhan.CalculationMethod.MuslimWorldLeague(); break;
                case 'Egyptian': params = adhan.CalculationMethod.Egyptian(); break;
                case 'Karachi': params = adhan.CalculationMethod.Karachi(); break;
                case 'UmmAlQura': params = adhan.CalculationMethod.UmmAlQura(); break;
                case 'Dubai': params = adhan.CalculationMethod.Dubai(); break;
                case 'Qatar': params = adhan.CalculationMethod.Qatar(); break;
                case 'Kuwait': params = adhan.CalculationMethod.Kuwait(); break;
                case 'MoonsightingCommittee': params = adhan.CalculationMethod.MoonsightingCommittee(); break;
                case 'Singapore': params = adhan.CalculationMethod.Singapore(); break;
                case 'Tehran': params = adhan.CalculationMethod.Tehran(); break;
                case 'Turkey': params = adhan.CalculationMethod.Turkey(); break;
                case 'NorthAmerica':
                default:
                    params = adhan.CalculationMethod.NorthAmerica();
                    break;
            }

            // Apply custom angles
            if (this.settings.fajrAngle) {
                params.fajrAngle = parseFloat(this.settings.fajrAngle);
            }
            if (this.settings.ishaAngle) {
                params.ishaAngle = parseFloat(this.settings.ishaAngle);
            }

            return params;
        },

        calculatePrayerTimes(lat, lng) {
            if (typeof adhan === 'undefined') {
                this.locationInfo = "Error: Adhan library not loaded";
                return;
            }
            this.coordinates = new adhan.Coordinates(lat, lng);

            const params = this.getCalculationParams();

            const date = new Date();
            this.prayerTimesObj = new adhan.PrayerTimes(this.coordinates, date, params);

            this.updatePrayerTimesDisplay(this.prayerTimesObj);
        },

        updatePrayerTimesDisplay(timesObj) {
            this.prayerTimes = {
                'Fajr': timesObj.fajr.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                'Sunrise': timesObj.sunrise.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                'Dhuhr': timesObj.dhuhr.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                'Asr': timesObj.asr.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                'Maghrib': timesObj.maghrib.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                'Isha': timesObj.isha.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
            };
        }
    }
}
