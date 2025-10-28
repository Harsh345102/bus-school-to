import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { getSupabaseData, subscribeToSupabaseChanges } from '@/lib/supabaseHelpers';
import { MapPin, Navigation, Crosshair, Clock, AlertCircle, ExternalLink, Star, Circle } from 'lucide-react';

interface Assignment {
  studentId: string;
  busUserId: string;
  busId: string;
  assignedAt: string;
  owner?: string;
}

interface BusLoc {
  owner: string;
  busUserId: string;
  busId: string;
  lat: number;
  lng: number;
  updatedAt: string;
}

const ASSIGNMENTS_GLOBAL_KEY = 'royal-academy-bus-assignments-global';
const BUS_LOCATIONS_KEY = 'royal-academy-bus-locations';
const BUS_KEY = 'royal-academy-auth-buses';
const BUS_MESSAGES_GLOBAL_KEY = 'royal-academy-bus-messages-global';

interface BusMsg {
  id: string;
  owner: string;
  busUserId: string;
  busId: string;
  type: 'good' | 'bad';
  text: string;
  image1?: string;
  image2?: string;
  createdAt: string;
  to: 'all' | 'student';
  studentIds?: string[];
}

const StudentTrackBus: React.FC = () => {
  const navigate = useNavigate();
  const [studentId, setStudentId] = useState<string>('');
  const [studentInfo, setStudentInfo] = useState<{ id?: string; studentId?: string; email?: string; name?: string; class?: string; section?: string; rollNumber?: string | number } | null>(null);
  const [myAssignment, setMyAssignment] = useState<Assignment | null>(null);
  const [busLoc, setBusLoc] = useState<BusLoc | null>(null);
  const [status, setStatus] = useState<string>('');
  const [myLatLng, setMyLatLng] = useState<{lat: number; lng: number} | null>(null);
  const [distanceKm, setDistanceKm] = useState<number | null>(null);
  const [geoError, setGeoError] = useState<string | null>(null);
  const [messages, setMessages] = useState<BusMsg[]>([]);
  const mapRef = useRef<HTMLDivElement | null>(null);
  const mapObj = useRef<any>(null);
  const busMarkerRef = useRef<any>(null);
  const meMarkerRef = useRef<any>(null);
  const polylineRef = useRef<any>(null);
  const [mapsReady, setMapsReady] = useState(false);
  const apiKey = (import.meta as any).env?.VITE_GOOGLE_MAPS_API_KEY || localStorage.getItem('royal-academy-google-maps-api-key') || '';

  useEffect(() => {
    // Identify current student + enrich with profile from stores
    const cs = localStorage.getItem('currentStudent');
    const sid = localStorage.getItem('studentId') || '';
    const email = localStorage.getItem('studentEmail') || '';
    let base: any = null;
    try { base = cs ? JSON.parse(cs) : null; } catch {}

    const authStudents = JSON.parse(localStorage.getItem('royal-academy-auth-students') || '[]');
    const regStudents = JSON.parse(localStorage.getItem('royal-academy-students') || '[]');

    let matched = base || null;
    if (!matched && email) {
      matched = authStudents.find((s: any) => s.email === email) || regStudents.find((s: any) => s.email === email) || null;
    }

    const id = matched?.studentId || matched?.id || sid || '';
    setStudentId(id);
    setStudentInfo({
      id: matched?.id,
      studentId: matched?.studentId,
      email: matched?.email || email || undefined,
      name: matched?.username || matched?.name || matched?.fullName,
      class: matched?.class ? String(matched.class) : undefined,
      section: matched?.section ? String(matched.section).toUpperCase() : undefined,
      rollNumber: matched?.rollNumber
    });
  }, []);

  useEffect(() => {
    if (!studentId && !studentInfo) return;
    const init = async () => {
      const all = await getSupabaseData<any[]>(ASSIGNMENTS_GLOBAL_KEY, []);
      const candidates = new Set<string>();
      if (studentId) candidates.add(String(studentId));
      if (studentInfo?.id) candidates.add(String(studentInfo.id));
      if (studentInfo?.studentId) candidates.add(String(studentInfo.studentId));

      const normClass = (v: any) => {
        if (!v) return '';
        const s = String(v);
        const digits = s.match(/\d+/);
        return digits ? digits[0] : s.trim();
      };
      const matchFrom = (arr: any[]) => {
        let mine = (arr || []).filter(a => candidates.has(String(a.studentId)));
        if (mine.length === 0 && studentInfo) {
          const wantClass = normClass(studentInfo.class);
          const wantSection = String(studentInfo.section || '').toUpperCase();
          const wantRoll = studentInfo.rollNumber != null ? String(studentInfo.rollNumber) : '';
          mine = (arr || []).filter(a => {
            const aClass = normClass(a.class);
            const aSection = String(a.section || '').toUpperCase();
            const aRoll = a.rollNumber != null ? String(a.rollNumber) : '';
            const classOk = !wantClass || aClass === wantClass;
            const sectionOk = !wantSection || aSection === wantSection;
            const rollOk = !wantRoll || aRoll === wantRoll;
            // Do not require name equality (names can differ slightly)
            return classOk && sectionOk && rollOk;
          });
        }
        return mine.sort((a: any,b: any) => new Date(b.assignedAt).getTime() - new Date(a.assignedAt).getTime())[0] || null;
      };

      // 1) Try global mapping first
      let picked: Assignment | null = matchFrom(all);

      // 2) If not found, scan per-owner keys using all bus owners
      if (!picked) {
        const buses = await getSupabaseData<any[]>(BUS_KEY, []);
        const ownerSet = new Set<string>();
        (buses || []).forEach((b: any) => ownerSet.add(String((b.owner || '').toLowerCase())));
        const principalEmail = (localStorage.getItem('principalEmail') || 'principal.1025@gmail.com').toLowerCase();
        ownerSet.add(principalEmail);
        ownerSet.add(''); // legacy empty-owner writes
        const owners: string[] = Array.from(ownerSet);
        for (const owner of owners) {
          const ownerAssignments = await getSupabaseData<any[]>(`royal-academy-bus-assignments:${owner}`, []);
          const found = matchFrom(ownerAssignments);
          if (found) { picked = found; break; }
        }
      }

      setMyAssignment(picked);

      const locs = await getSupabaseData<BusLoc[]>(BUS_LOCATIONS_KEY, []);
      if (picked) {
        const current = (locs || []).find(l => l.busUserId === (picked as any).busUserId) || null;
        setBusLoc(current);
        setStatus(current ? '' : 'Assigned bus found. Waiting for the driver to start tracking...');

        // Load messages for this bus
        const allMsgs = await getSupabaseData<BusMsg[]>(BUS_MESSAGES_GLOBAL_KEY, []);
        const mineMsgs = (allMsgs || []).filter(m => m.busUserId === (picked as any).busUserId)
          .filter(m => m.to === 'all' || (m.to === 'student' && m.studentIds?.includes(studentId)) )
          .sort((a,b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        setMessages(mineMsgs);
      } else {
        setStatus('No bus assignment found for your account');
      }
    };
    init();
  }, [studentId, studentInfo]);

  useEffect(() => {
    if (!apiKey) return;
    const existing = document.querySelector(`script[data-google-maps-loader="1"]`);
    if (existing) {
      if ((window as any).google?.maps) setMapsReady(true);
      return;
    }
    const s = document.createElement('script');
    s.src = `https://maps.googleapis.com/maps/api/js?key=${apiKey}`;
    s.async = true;
    s.defer = true;
    s.setAttribute('data-google-maps-loader', '1');
    s.onload = () => setMapsReady(true);
    document.body.appendChild(s);
  }, [apiKey]);

  const isTrackingActive = useMemo(() => {
    if (!busLoc?.updatedAt) return false;
    const lastUpdate = new Date(busLoc.updatedAt).getTime();
    const now = Date.now();
    const threeMinutes = 3 * 60 * 1000;
    return (now - lastUpdate) < threeMinutes;
  }, [busLoc]);

  useEffect(() => {
    if (!mapsReady || !busLoc || !isTrackingActive || !mapRef.current) return;
    const g = (window as any).google;
    if (!mapObj.current) {
      mapObj.current = new g.maps.Map(mapRef.current, {
        center: { lat: busLoc.lat, lng: busLoc.lng },
        zoom: 15,
        mapTypeControl: false,
        streetViewControl: false,
        fullscreenControl: true,
      });
    }
    if (!busMarkerRef.current) {
      busMarkerRef.current = new g.maps.Marker({
        position: { lat: busLoc.lat, lng: busLoc.lng },
        map: mapObj.current,
        label: 'Bus',
      });
    } else {
      busMarkerRef.current.setPosition({ lat: busLoc.lat, lng: busLoc.lng });
    }
    mapObj.current.setCenter({ lat: busLoc.lat, lng: busLoc.lng });

    if (myLatLng) {
      if (!meMarkerRef.current) {
        meMarkerRef.current = new g.maps.Marker({ position: myLatLng, map: mapObj.current, label: 'You' });
      } else {
        meMarkerRef.current.setPosition(myLatLng);
      }
      if (!polylineRef.current) {
        polylineRef.current = new g.maps.Polyline({
          path: [myLatLng, { lat: busLoc.lat, lng: busLoc.lng }],
          geodesic: true,
          strokeColor: '#3b82f6',
          strokeOpacity: 0.8,
          strokeWeight: 4,
        });
        polylineRef.current.setMap(mapObj.current);
      } else {
        polylineRef.current.setPath([myLatLng, { lat: busLoc.lat, lng: busLoc.lng }]);
      }
    }
  }, [mapsReady, busLoc, myLatLng, isTrackingActive]);

  useEffect(() => {
    const unsub = subscribeToSupabaseChanges<BusLoc[]>(BUS_LOCATIONS_KEY, (val) => {
      if (!myAssignment) return;
      const current = (Array.isArray(val) ? val : []).find(l => l.busUserId === myAssignment.busUserId) || null;
      setBusLoc(current);
      if (!current) setStatus('Waiting for the bus to start tracking...'); else setStatus('');
    });
    return () => { try { unsub(); } catch {} };
  }, [myAssignment]);

  // Also subscribe to global assignment updates so newly assigned students pick up without reload
  useEffect(() => {
    const unsub = subscribeToSupabaseChanges<any[]>(ASSIGNMENTS_GLOBAL_KEY, (val) => {
      if (!val) return;
      // Re-run init matching quickly using latest global map
      const all = Array.isArray(val) ? val : [];
      const candidates = new Set<string>();
      if (studentId) candidates.add(String(studentId));
      if (studentInfo?.id) candidates.add(String(studentInfo.id));
      if (studentInfo?.studentId) candidates.add(String(studentInfo.studentId));
      let mine = all.filter((a: any) => candidates.has(String(a.studentId)));
      if (mine.length === 0 && studentInfo) {
        mine = all.filter((a: any) =>
          (!studentInfo.class || String(a.class) === String(studentInfo.class)) &&
          (!studentInfo.section || String(a.section).toUpperCase() === String(studentInfo.section).toUpperCase()) &&
          (!studentInfo.rollNumber || String(a.rollNumber) === String(studentInfo.rollNumber)) &&
          (!studentInfo.name || String(a.studentName || '').toLowerCase() === String(studentInfo.name || '').toLowerCase())
        );
      }
      const picked: any = mine.sort((a: any,b: any) => new Date(b.assignedAt).getTime() - new Date(a.assignedAt).getTime())[0] || null;
      if (picked) setMyAssignment(picked);
    });
    return () => { try { unsub(); } catch {} };
  }, [studentId, studentInfo]);

  const mapSrc = useMemo(() => {
    if (!busLoc) return '';
    const { lat, lng } = busLoc;
    return `https://maps.google.com/maps?q=${lat},${lng}&z=15&output=embed`;
  }, [busLoc]);

  const openDirections = () => {
    if (!myLatLng || !busLoc) return;
    const origin = `${myLatLng.lat},${myLatLng.lng}`;
    const dest = `${busLoc.lat},${busLoc.lng}`;
    const url = `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(origin)}&destination=${encodeURIComponent(dest)}&travelmode=driving`;
    window.open(url, '_blank');
  };

  const haversineKm = (a: {lat:number; lng:number}, b: {lat:number; lng:number}) => {
    const R = 6371; // km
    const dLat = ((b.lat - a.lat) * Math.PI) / 180;
    const dLng = ((b.lng - a.lng) * Math.PI) / 180;
    const lat1 = (a.lat * Math.PI) / 180;
    const lat2 = (b.lat * Math.PI) / 180;
    const sinDLat = Math.sin(dLat/2);
    const sinDLng = Math.sin(dLng/2);
    const c = 2 * Math.asin(Math.sqrt(sinDLat*sinDLat + Math.cos(lat1)*Math.cos(lat2)*sinDLng*sinDLng));
    return R * c;
  };

  const traceDistance = () => {
    if (!('geolocation' in navigator)) {
      setGeoError('Geolocation not supported by your browser');
      return;
    }
    setGeoError(null);
    navigator.geolocation.getCurrentPosition((pos) => {
      const here = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      setMyLatLng(here);
      if (busLoc) {
        const km = haversineKm(here, { lat: busLoc.lat, lng: busLoc.lng });
        setDistanceKm(Math.round(km * 100) / 100);
      }
    }, (err) => {
      setGeoError(err.message || 'Location error');
    }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 });
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-background via-background to-muted/20 p-4">
      <div className="container mx-auto max-w-5xl">
        <motion.div initial={{ opacity: 0, y: -20 }} animate={{ opacity: 1, y: 0 }} className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-gradient-to-r from-royal to-gold flex items-center justify-center">
              <MapPin className="h-5 w-5 text-white" />
            </div>
            <div>
              <h1 className="text-2xl font-bold">Track My Bus</h1>
              <p className="text-muted-foreground text-sm">Live location of your assigned bus</p>
            </div>
          </div>
          <Button variant="outline" onClick={() => navigate('/student-dashboard')}>Back</Button>
        </motion.div>

        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}>
          <Card className="bg-card/95 backdrop-blur-md border-border/50">
            <CardHeader>
              <CardTitle>Live Map</CardTitle>
              <CardDescription>
                {myAssignment ? (
                  <span>Bus ID: <code className="text-xs">{myAssignment.busId}</code></span>
                ) : (
                  <span>No assigned bus</span>
                )}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {status && (
                <div className="flex items-center gap-2 text-amber-600 text-sm mb-3">
                  <AlertCircle className="h-4 w-4" />
                  <span>{status}</span>
                </div>
              )}
              <div className="aspect-video w-full rounded-lg overflow-hidden border border-border/50 bg-muted">
                {busLoc && isTrackingActive ? (
                  apiKey && mapsReady ? (
                    <div ref={mapRef} className="w-full h-full" />
                  ) : (
                    <iframe title="bus-map" src={mapSrc} className="w-full h-full" loading="lazy" referrerPolicy="no-referrer-when-downgrade" />
                  )
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-muted-foreground text-sm">
                    {busLoc && !isTrackingActive ? 'No bus found currently' : 'Map will appear when the bus starts tracking'}
                  </div>
                )}
              </div>

              <div className="mt-4 flex flex-col sm:flex-row gap-2 sm:items-center sm:justify-between">
                <div className="text-xs text-muted-foreground flex items-center gap-2">
                  <Clock className="h-4 w-4" />
                  <span>Last update: {busLoc?.updatedAt ? new Date(busLoc.updatedAt).toLocaleTimeString() : '—'}</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" onClick={traceDistance} className="gap-2"><RulerIcon />Trace Distance</Button>
                  <Button size="sm" variant="outline" onClick={openDirections} disabled={!myLatLng || !busLoc} className="gap-2">
                    <Navigation className="h-4 w-4" />
                    Open in Google Maps
                  </Button>
                </div>
              </div>

              {distanceKm != null && (
                <div className="mt-3 text-sm">
                  <span className="font-medium">Distance from you:</span> {distanceKm} km
                </div>
              )}

              {geoError && (
                <div className="mt-2 text-sm text-destructive flex items-center gap-2">
                  <AlertCircle className="h-4 w-4" />
                  <span>{geoError}</span>
                </div>
              )}
            </CardContent>
          </Card>
        </motion.div>

        {/* Messages from driver */}
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="mt-4">
          <Card className="bg-card/95 backdrop-blur-md border-border/50">
            <CardHeader>
              <CardTitle>Messages from your Bus</CardTitle>
              <CardDescription>Good messages are marked with a green star, bad messages with a red circle</CardDescription>
            </CardHeader>
            <CardContent>
              {messages.length === 0 ? (
                <div className="text-sm text-muted-foreground">No messages yet</div>
              ) : (
                <div className="space-y-2">
                  {messages.map(m => (
                    <div key={m.id} className="border rounded p-2 flex items-start gap-3">
                      <div className={m.type === 'good' ? 'text-green-500' : 'text-red-500'}>
                        {m.type === 'good' ? <Star className="h-4 w-4" /> : <Circle className="h-4 w-4" />}
                      </div>
                      <div className="flex-1">
                        <div className="text-sm">{m.text}</div>
                        <div className="text-xs text-muted-foreground">{new Date(m.createdAt).toLocaleString()}</div>
                        <div className="flex gap-2 mt-1">
                          {m.image1 && <img src={m.image1} className="h-14 w-14 object-cover rounded border" />}
                          {m.image2 && <img src={m.image2} className="h-14 w-14 object-cover rounded border" />}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </motion.div>
      </div>
    </div>
  );
};

const RulerIcon: React.FC = () => (
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4">
    <path d="M3 7a2 2 0 012-2h14a2 2 0 012 2v10a2 2 0 01-2 2H5a2 2 0 01-2-2V7zm4 2h2v2H7V9zm4 0h2v2h-2V9zm4 0h2v2h-2V9zm-8 4h2v2H7v-2zm4 0h2v2h-2v-2zm4 0h2v2h-2v-2z" />
  </svg>
);

export default StudentTrackBus;
