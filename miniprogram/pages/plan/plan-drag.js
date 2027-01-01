module.exports = {
    onSlotLongPress(event) {
        if (!this.data.editMode) {
            return;
        }
        const slotKey = event.currentTarget.dataset.slot;
        if (!slotKey || this.data.placingAnchor !== '') {
            return;
        }
        const slotRef = this.findSlotByKey(this.getRawDay(), slotKey);
        if (!slotRef || !slotRef.slot || !slotRef.slot.item) {
            wx.showToast({ title: '空时段没有内容可拖', icon: 'none' });
            return;
        }
        this.startDrag('slot', slotKey, event.touches[0].clientX, event.touches[0].clientY, slotRef.slot.item.name);
    },

    onAnchorLongPress(event) {
        if (!this.data.editMode) {
            return;
        }
        const anchorKey = event.currentTarget.dataset.anchor;
        if (!anchorKey) {
            return;
        }
        const rawDay = this.getRawDay();
        const anchor = (rawDay && rawDay.anchorPool || []).find(item => item.key === anchorKey);
        if (!anchor) {
            return;
        }
        this.startDrag('anchor', anchorKey, event.touches[0].clientX, event.touches[0].clientY, anchor.name);
    },

    startDrag(type, key, clientX, clientY, name) {
        this._drag = {
            type: type,
            key: key,
            moved: false,
            rects: [],
            startScrollTop: this._pageScrollTop || 0,
        };
        wx.vibrateShort({ type: 'medium' });

        wx.createSelectorQuery().selectAll('.slot-card').boundingClientRect(rects => {
            if (!this._drag) {
                return;
            }
            const slots = (this.getRawDay() && this.getRawDay().slots) || [];
            this._drag.rects = (rects || []).map((rect, index) => ({
                key: slots[index] ? this.data.activeDay + '-' + slots[index].slotKey : '',
                top: rect.top,
                bottom: rect.bottom,
                width: rect.width,
            })).filter(rect => rect.key !== '');
            this.setData({
                dragging: true,
                dragGhost: { x: clientX - 70, y: clientY - 26, name: name, width: Math.min(280, this._drag.rects.length > 0 ? this._drag.rects[0].width : 280) },
            });
        }).exec();
    },

    onDragMove(event) {
        if (!this._drag) {
            return;
        }
        const touch = event.touches[0];
        const deltaX = touch.clientX - (this._drag.lastX === undefined ? touch.clientX : this._drag.lastX);
        const deltaY = touch.clientY - (this._drag.lastY === undefined ? touch.clientY : this._drag.lastY);
        this._drag.lastX = touch.clientX;
        this._drag.lastY = touch.clientY;
        this._drag.moved = this._drag.moved || Math.abs(deltaX) > 2 || Math.abs(deltaY) > 2;

        const ghost = this.data.dragGhost;
        this.setData({
            dragGhost: { ...ghost, x: touch.clientX - 70, y: touch.clientY - 26 },
        });

        // 命中检测：拖拽起点的卡片坐标 + 页面滚动补偿
        const delta = (this._pageScrollTop || 0) - this._drag.startScrollTop;
        let hoverKey = '';
        this._drag.rects.forEach(rect => {
            const top = rect.top - delta;
            const bottom = rect.bottom - delta;
            if (touch.clientY >= top && touch.clientY <= bottom) {
                hoverKey = rect.key;
            }
        });
        if (hoverKey !== this.data.dragOverKey) {
            this.setData({ dragOverKey: hoverKey });
        }
    },

    onDragEnd() {
        const drag = this._drag;
        if (!drag) {
            return;
        }
        this._drag = null;
        if (drag.moved) {
            this._dragJustMoved = true; // 防止 touchend 触发卡片的 tap 逻辑
        }
        const targetKey = this.data.dragOverKey;
        this.setData({ dragging: false, dragOverKey: '' });

        if (!drag.moved) {
            return;
        }
        if (!targetKey || targetKey === drag.key) {
            return;
        }
        if (drag.type === 'slot') {
            this.swapSlotContents(drag.key, targetKey);
        } else {
            this.dropAnchorToSlot(drag.key, targetKey);
        }
    },

    // 两个时段交换内容：时段时间原地不动，内容（含建议时长）跟着走
    swapSlotContents(sourceKey, targetKey) {
        const sourceRef = this.findSlotByKey(this.getRawDay(), sourceKey);
        const targetRef = this.findSlotByKey(this.getRawDay(), targetKey);
        if (!sourceRef || !targetRef || !sourceRef.slot || !targetRef.slot) {
            return;
        }
        const temp = sourceRef.slot.item;
        sourceRef.slot.item = targetRef.slot.item;
        targetRef.slot.item = temp;
        if (sourceRef.slot.item) {
            sourceRef.slot.item.anchored = sourceRef.slot.item.anchored;
        }
        wx.showToast({ title: '已交换内容，时段时间不变', icon: 'none' });
        this.saveAndRefresh(this.data.activeDay);
    },

    dropAnchorToSlot(anchorKey, targetSlotKey) {
        const rawDay = this.getRawDay();
        if (!rawDay) {
            return;
        }
        const anchorIndex = (rawDay.anchorPool || []).findIndex(anchor => anchor.key === anchorKey);
        if (anchorIndex === -1) {
            return;
        }
        const targetRef = this.findSlotByKey(rawDay, targetSlotKey);
        if (!targetRef || !targetRef.slot) {
            return;
        }
        const anchor = rawDay.anchorPool[anchorIndex];
        targetRef.slot.item = {
            poiId: anchor.poiId || '',
            name: anchor.name,
            type: '景点',
            location: {
                lng: anchor.location.lng,
                lat: anchor.location.lat,
                address: anchor.address || '',
            },
            durationMin: 0,
            userDurationMin: 0,
            cost: 0,
            note: '你指定必去的地点',
            aiEstimated: false,
            anchored: true,
            transportToNext: { mode: '', minutes: 0 },
        };
        rawDay.anchorPool.splice(anchorIndex, 1);
        wx.showToast({ title: '已放置「' + anchor.name + '」', icon: 'none' });
        this.saveAndRefresh(targetRef.dayIndex);
    },

    // ---------- 工具 ----------

};
