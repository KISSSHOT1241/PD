Component({
    properties: {
        visible: Boolean,
        value: String,   // 'YYYY-MM-DD'
        min: String,     // 早于该日期不可选，空 = 不限制
        title: String,
    },

    data: {
        year: 2027,
        month: 1,
        grid: [],
        weekLabels: ['日', '一', '二', '三', '四', '五', '六'],
        selected: '',
    },

    observers: {
        'visible, value': function (visible) {
            if (visible) {
                this.initMonth();
            }
        },
    },

    methods: {
        noop() {},

        pad(v) {
            return v < 10 ? '0' + String(v) : String(v);
        },

        today() {
            const d = new Date();
            return d.getFullYear() + '-' + this.pad(d.getMonth() + 1) + '-' + this.pad(d.getDate());
        },

        parseDate(text) {
            const d = new Date(String(text || '').replace(/-/g, '/'));
            return Number.isNaN(d.getTime()) ? new Date() : d;
        },

        initMonth() {
            const base = this.parseDate(this.data.value);
            const selected = this.data.value && this.data.value !== '' ? this.data.value : '';
            this.setData({
                year: base.getFullYear(),
                month: base.getMonth() + 1,
                selected: selected,
                grid: this.buildGrid(base.getFullYear(), base.getMonth() + 1, selected),
            });
        },

        buildGrid(year, month, selected) {
            const lead = new Date(year, month - 1, 1).getDay();
            const daysInMonth = new Date(year, month, 0).getDate();
            const min = this.data.min || '';
            const today = this.today();
            const cells = [];

            for (let i = 0; i < lead; i += 1) {
                cells.push({ key: 'blank-' + i, day: 0 });
            }
            for (let d = 1; d <= daysInMonth; d += 1) {
                const dateText = year + '-' + this.pad(month) + '-' + this.pad(d);
                cells.push({
                    key: 'd' + d,
                    day: d,
                    date: dateText,
                    disabled: min !== '' && dateText < min,
                    selected: dateText === selected,
                    isToday: dateText === today,
                });
            }
            while (cells.length % 7 !== 0) {
                cells.push({ key: 'blank-t' + cells.length, day: 0 });
            }
            return cells;
        },

        prevMonth() {
            this.shiftMonth(-1);
        },

        nextMonth() {
            this.shiftMonth(1);
        },

        shiftMonth(delta) {
            let year = this.data.year;
            let month = this.data.month + delta;
            if (month < 1) { month = 12; year -= 1; }
            if (month > 12) { month = 1; year += 1; }
            this.setData({
                year: year,
                month: month,
                grid: this.buildGrid(year, month, this.data.selected),
            });
        },

        tapDay(event) {
            const cell = event.currentTarget.dataset.cell;
            if (!cell || !cell.day || cell.disabled) {
                return;
            }
            this.triggerEvent('select', { date: cell.date });
            this.triggerEvent('close');
        },

        close() {
            this.triggerEvent('close');
        },
    },
});
