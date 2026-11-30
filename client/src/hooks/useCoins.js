import { useState, useEffect, useRef } from 'react';
import { API_BASE } from '../config/apiBase';
import { mmDebug } from '../utils/mmDebug';
import { fetchJsonWithTimeout } from '../utils/fetchJsonWithTimeout';

const CLAIM_INTERVAL_MS = 60 * 60 * 1000; // 1 hour

export function formatTimeUntilClaim(ms) {
    if (!ms || ms <= 0) return 'Available to collect';
    const m = Math.floor(ms / 60000);
    const s = Math.floor((ms % 60000) / 1000);
    if (m > 0) return `${m}m ${s}s`;
    return `${s}s`;
}

export function useCoins() {
    const [balance, setBalance] = useState(0);
    const [history, setHistory] = useState(() => {
        try { return JSON.parse(localStorage.getItem('mm_coin_history')) || []; }
        catch { return []; }
    });

    const addHistory = (reason, amount) => {
        setHistory(prev => {
            const next = [{ id: Date.now() + Math.random(), reason, amount, date: Date.now() }, ...prev].slice(0, 50);
            localStorage.setItem('mm_coin_history', JSON.stringify(next));
            return next;
        });
    };
    const [streak, setStreak] = useState(1);
    const [nextClaim, setNextClaim] = useState(0);
    const [canClaim, setCanClaim] = useState(false);
    const [registered, setRegistered] = useState(false);
    const [activeSeconds, setActiveSeconds] = useState(0);
    const [loading, setLoading] = useState(true);
    const [hasSynced, setHasSynced] = useState(false);
    const retryTimerRef = useRef(null);
    const fetchGenRef = useRef(0);

    const fetchStatus = async (retries = 3) => {
        const gen = ++fetchGenRef.current;
        try {
            const { res, data } = await fetchJsonWithTimeout(`${API_BASE}/api/user/coins`, { credentials: 'include' }, 8000);
            if (gen !== fetchGenRef.current) return;
            if (res.ok) {
                if (data.coins !== undefined) setBalance(data.coins);
                setStreak(data.streak);
                setCanClaim(!!data.canClaim);
                setNextClaim(data.nextClaim ?? 0);
                if (data.registered !== undefined) setRegistered(!!data.registered);
                if (data.activeSeconds !== undefined) setActiveSeconds(Number(data.activeSeconds) || 0);
                setHasSynced(true);
            } else if (retries > 0) {
                retryTimerRef.current = setTimeout(() => fetchStatus(retries - 1), 2000);
            }
        } catch (e) {
            mmDebug('coins.fetch', e);
            if (retries > 0 && gen === fetchGenRef.current) {
                retryTimerRef.current = setTimeout(() => fetchStatus(retries - 1), 2000);
            }
        } finally {
            if (gen === fetchGenRef.current) setLoading(false);
        }
    };

    const claimCoins = async () => {
        if (!canClaim) return false;
        try {
            // Signed-in voice users get the reward in the wallet they see.
            let audioSession = null;
            try { audioSession = sessionStorage.getItem('mm_audio_session'); } catch { /* private mode */ }
            const res = await fetch(`${API_BASE}/api/user/claim`, {
                method: 'POST',
                credentials: 'include',
                headers: audioSession ? { 'x-audio-session': audioSession } : undefined,
            });
            if (res.ok) {
                const data = await res.json();
                if (Number.isFinite(Number(data.coins))) setBalance(Number(data.coins));
                setStreak(data.streak);
                setCanClaim(false);
                setNextClaim(CLAIM_INTERVAL_MS);
                const payout = Number(data.payout);
                return Number.isFinite(payout) && payout > 0 ? payout : true;
            }
            // Server rejected (usually too early) — resync instead of leaving UI claimable.
            await fetchStatus(0);
        } catch (e) {
            mmDebug('coins.claim', e);
        }
        return false;
    };

    useEffect(() => {
        fetchStatus();
        const interval = setInterval(fetchStatus, 30000);
        return () => {
            clearInterval(interval);
            clearTimeout(retryTimerRef.current);
        };
    }, []);

    // Countdown every second when !canClaim
    useEffect(() => {
        if (!hasSynced || canClaim || nextClaim <= 0) return;
        const t = setInterval(() => setNextClaim((p) => Math.max(0, p - 1000)), 1000);
        return () => clearInterval(t);
    }, [canClaim, nextClaim, hasSynced]);

    // When local timer hits zero, ask the server before showing claim again.
    useEffect(() => {
        if (!hasSynced || canClaim || nextClaim > 0) return;
        fetchStatus(0);
    }, [nextClaim, hasSynced, canClaim]);

    return {
        balance,
        streak,
        nextClaim,
        canClaim,
        claimCoins,
        refresh: fetchStatus,
        setBalance,
        history,
        addHistory,
        registered,
        activeSeconds,
        loading,
        hasSynced,
    };
}
