import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { getSupabaseData, subscribeToSupabaseChanges } from '@/lib/supabaseHelpers';
import { MapPin, Navigation, Crosshair, Clock, AlertCircle, ExternalLink, Star, Circle, Bus, ArrowLeft, Check } from 'lucide-react';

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
  const [busInfo, setBusInfo] = useState<any>(null);
  const mapRef = useRef<HTMLDivElement | null>(null);
  const mapObj = useRef<any>(null);
  const busMarkerRef = useRef<any>(null);
  const meMarkerRef = useRef<any>(null);
  const polylineRef = useRef<any>(null);
  const [mapsReady, setMapsReady] = useState(false);
  const [autoTracking, setAutoTracking] = useState(false);
  const apiKey = (import.meta as any).env?.VITE_GOOGLE_MAPS_API_KEY || localStorage.getItem('royal-academy-google-maps-api-key') || '';

  useEffect(() => {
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
            return classOk && sectionOk && rollOk;
          });
        }
        return mine.sort((a: any,b: any) => new Date(b.assignedAt).getTime() - new Date(a.assignedAt).getTime())[0] || null;
      };

      let picked: Assignment | null = matchFrom(all);

      if (!picked) {
        const buses = await getSupabaseData<any[]>(BUS_KEY, []);
        const ownerSet = new Set<string>();
        (buses || []).forEach((b: any) => ownerSet.add(String((b.owner || '').toLowerCase())));
        const principalEmail = (localStorage.getItem('principalEmail') || 'principal.1025@gmail.com').toLowerCase();
        ownerSet.add(principalEmail);
        ownerSet.add('');
        const owners: string[] = Array.from(ownerSet);
        for (const owner of owners) {
          const ownerAssignments = await getSupabaseData<any[]>(`royal-academy-bus-assignments:${owner}`, []);
          const found = matchFrom(ownerAssignments);
          if (found) { picked = found; break; }
        }
      }

      setMyAssignment(picked);

      if (picked) {
        const buses = await getSupabaseData<any[]>(BUS_KEY, []);
        const myBus = buses.find(b => b.busId === picked.busId);
        setBusInfo(myBus);
      }

      const locs = await getSupabaseData<BusLoc[]>(BUS_LOCATIONS_KEY, []);
      if (picked) {
        const current = (locs || []).find(l => l.busUserId === (picked as any).busUserId) || null;
        setBusLoc(current);
        setStatus(current ? '' : 'Assigned bus found. Waiting for the driver to start tracking...');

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
        zoom: 14,
        mapTypeControl: false,
        streetViewControl: false,
        fullscreenControl: true,
        styles: [
          {
            featureType: "poi",
            stylers: [{ visibility: "simplified" }]
          }
        ]
      });
    }
    
    const busSvgIcon = {
      path: 'M4 16c0 .88.39 1.67 1 2.22V20c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-1h8v1c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-1.78c.61-.55 1-1.34 1-2.22V6c0-3.5-3.58-4-8-4s-8 .5-8 4v10zm3.5 1c-.83 0-1.5-.67-1.5-1.5S6.67 14 7.5 14s1.5.67 1.5 1.5S8.33 17 7.5 17zm9 0c-.83 0-1.5-.67-1.5-1.5s.67-1.5 1.5-1.5 1.5.67 1.5 1.5-.67 1.5-1.5 1.5zm1.5-6H6V6h12v5z',
      fillColor: '#ef4444',
      fillOpacity: 1,
      strokeColor: '#ffffff',
      strokeWeight: 2,
      scale: 1.5,
      anchor: new g.maps.Point(12, 12),
    };

    const homeSvgIcon = {
      path: 'M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z',
      fillColor: '#22c55e',
      fillOpacity: 1,
      strokeColor: '#ffffff',
      strokeWeight: 2,
      scale: 1.5,
      anchor: new g.maps.Point(12, 12),
    };

    if (!busMarkerRef.current) {
      busMarkerRef.current = new g.maps.Marker({
        position: { lat: busLoc.lat, lng: busLoc.lng },
        map: mapObj.current,
        icon: busSvgIcon,
        title: 'Bus Location',
        zIndex: 1000
      });
    } else {
      busMarkerRef.current.setPosition({ lat: busLoc.lat, lng: busLoc.lng });
      busMarkerRef.current.setIcon(busSvgIcon);
    }

    if (myLatLng) {
      if (!meMarkerRef.current) {
        meMarkerRef.current = new g.maps.Marker({ 
          position: myLatLng, 
          map: mapObj.current,
          icon: homeSvgIcon,
          title: 'Your Location',
          zIndex: 999
        });
      } else {
        meMarkerRef.current.setPosition(myLatLng);
        meMarkerRef.current.setIcon(homeSvgIcon);
      }
      if (!polylineRef.current) {
        polylineRef.current = new g.maps.Polyline({
          path: [myLatLng, { lat: busLoc.lat, lng: busLoc.lng }],
          geodesic: true,
          strokeColor: '#2563eb',
          strokeOpacity: 1,
          strokeWeight: 5,
          icons: [{
            icon: {
              path: g.maps.SymbolPath.FORWARD_CLOSED_ARROW,
              scale: 3,
              strokeColor: '#2563eb',
            },
            offset: '50%',
            repeat: '100px'
          }]
        });
        polylineRef.current.setMap(mapObj.current);
      } else {
        polylineRef.current.setPath([myLatLng, { lat: busLoc.lat, lng: busLoc.lng }]);
      }

      const bounds = new g.maps.LatLngBounds();
      bounds.extend(myLatLng);
      bounds.extend({ lat: busLoc.lat, lng: busLoc.lng });
      mapObj.current.fitBounds(bounds);
      
      setTimeout(() => {
        const currentZoom = mapObj.current.getZoom();
        if (currentZoom > 14) {
          mapObj.current.setZoom(14);
        }
      }, 100);
    } else {
      mapObj.current.setCenter({ lat: busLoc.lat, lng: busLoc.lng });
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

  useEffect(() => {
    const unsub = subscribeToSupabaseChanges<any[]>(ASSIGNMENTS_GLOBAL_KEY, (val) => {
      if (!val) return;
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
    const R = 6371;
    const dLat = ((b.lat - a.lat) * Math.PI) / 180;
    const dLng = ((b.lng - a.lng) * Math.PI) / 180;
    const lat1 = (a.lat * Math.PI) / 180;
    const lat2 = (b.lat * Math.PI) / 180;
    const sinDLat = Math.sin(dLat/2);
    const sinDLng = Math.sin(dLng/2);
    const c = 2 * Math.asin(Math.sqrt(sinDLat*sinDLat + Math.cos(lat1)*Math.cos(lat2)*sinDLng*sinDLng));
    return R * c;
  };

  const estimateETA = (km: number): string => {
    const avgSpeedKmh = 30;
    const hours = km / avgSpeedKmh;
    const minutes = Math.round(hours * 60);
    if (minutes < 1) return 'Less than 1 min';
    if (minutes === 1) return '1 min';
    return `${minutes} mins`;
  };

  const traceDistance = () => {
    if (!('geolocation' in navigator)) {
      setGeoError('Geolocation not supported by your browser');
      return;
    }
    setGeoError(null);
    setAutoTracking(true);
    navigator.geolocation.getCurrentPosition((pos) => {
      const here = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      setMyLatLng(here);
      if (busLoc) {
        const km = haversineKm(here, { lat: busLoc.lat, lng: busLoc.lng });
        setDistanceKm(Math.round(km * 100) / 100);
      }
    }, (err) => {
      setGeoError(err.message || 'Location error');
      setAutoTracking(false);
    }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 });
  };

  useEffect(() => {
    if (!autoTracking || !busLoc) return;
    const interval = setInterval(() => {
      if ('geolocation' in navigator) {
        navigator.geolocation.getCurrentPosition((pos) => {
          const here = { lat: pos.coords.latitude, lng: pos.coords.longitude };
          setMyLatLng(here);
          if (busLoc) {
            const km = haversineKm(here, { lat: busLoc.lat, lng: busLoc.lng });
            setDistanceKm(Math.round(km * 100) / 100);
          }
        }, null, { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 });
      }
    }, 10000);
    return () => clearInterval(interval);
  }, [autoTracking, busLoc]);

  return (
    <div className="min-h-screen bg-gradient-to-br from-background via-background to-muted/20">
      {busLoc && isTrackingActive && (
        <motion.div 
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-green-600 text-white py-3 px-4 sticky top-0 z-50 shadow-lg"
        >
          <div className="container mx-auto max-w-5xl flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 bg-white/20 rounded-full flex items-center justify-center">
                <Check className="h-5 w-5" />
              </div>
              <div>
                <div className="font-semibold text-sm">Bus is on the way</div>
                {distanceKm != null && (
                  <div className="text-xs opacity-90">
                    {distanceKm.toFixed(1)} km away • ETA: {estimateETA(distanceKm)}
                  </div>
                )}
              </div>
            </div>
            <Button 
              size="sm" 
              variant="ghost" 
              className="text-white hover:bg-white/20"
              onClick={() => navigate('/student-dashboard')}
            >
              <ArrowLeft className="h-4 w-4 mr-1" />
              Back
            </Button>
          </div>
        </motion.div>
      )}

      <div className="container mx-auto max-w-5xl p-4">
        {(!busLoc || !isTrackingActive) && (
          <motion.div initial={{ opacity: 0, y: -20 }} animate={{ opacity: 1, y: 0 }} className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-gradient-to-r from-royal to-gold flex items-center justify-center">
                <Bus className="h-5 w-5 text-white" />
              </div>
              <div>
                <h1 className="text-2xl font-bold">Track My Bus</h1>
                <p className="text-muted-foreground text-sm">Live location of your assigned bus</p>
              </div>
            </div>
            <Button variant="outline" onClick={() => navigate('/student-dashboard')}>
              <ArrowLeft className="h-4 w-4 mr-2" />
              Back
            </Button>
          </motion.div>
        )}

        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}>
          <Card className="bg-card/95 backdrop-blur-md border-border/50 overflow-hidden">
            {status && (
              <div className="bg-amber-50 dark:bg-amber-950/20 border-b border-amber-200 dark:border-amber-900 px-4 py-3">
                <div className="flex items-center gap-2 text-amber-800 dark:text-amber-200 text-sm">
                  <AlertCircle className="h-4 w-4 flex-shrink-0" />
                  <span>{status}</span>
                </div>
              </div>
            )}
            
            <div className="aspect-[4/3] sm:aspect-video w-full overflow-hidden bg-muted relative">
              {busLoc && isTrackingActive ? (
                apiKey && mapsReady ? (
                  <div ref={mapRef} className="w-full h-full" />
                ) : (
                  <iframe title="bus-map" src={mapSrc} className="w-full h-full" loading="lazy" referrerPolicy="no-referrer-when-downgrade" />
                )
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center text-muted-foreground p-6">
                  <Bus className="h-16 w-16 mb-4 opacity-20" />
                  <p className="text-sm text-center">
                    {busLoc && !isTrackingActive ? 'Bus tracking is currently inactive' : 'Map will appear when the bus starts tracking'}
                  </p>
                </div>
              )}
            </div>

            <CardContent className="p-4 sm:p-6">
              {busInfo && (
                <div className="mb-4 pb-4 border-b border-border/50">
                  <div className="flex items-start gap-3">
                    <div className="w-12 h-12 rounded-full bg-gradient-to-br from-blue-500 to-blue-600 flex items-center justify-center flex-shrink-0">
                      <Bus className="h-6 w-6 text-white" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1">
                        <h3 className="font-semibold text-lg">{busInfo.routeName || 'Bus Route'}</h3>
                        <span className="text-xs bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 px-2 py-0.5 rounded-full">
                          {myAssignment?.busId}
                        </span>
                      </div>
                      <div className="text-sm text-muted-foreground space-y-0.5">
                        {busInfo.busNumber && <div>Bus No: {busInfo.busNumber}</div>}
                        {busInfo.driverName && <div>Driver: {busInfo.driverName}</div>}
                        {busInfo.driverPhone && <div>Contact: {busInfo.driverPhone}</div>}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
                {distanceKm != null && (
                  <div className="bg-muted/50 rounded-lg p-3">
                    <div className="text-xs text-muted-foreground mb-1">Distance</div>
                    <div className="text-2xl font-bold">{distanceKm.toFixed(1)} km</div>
                  </div>
                )}
                {distanceKm != null && (
                  <div className="bg-muted/50 rounded-lg p-3">
                    <div className="text-xs text-muted-foreground mb-1">Estimated Time</div>
                    <div className="text-2xl font-bold">{estimateETA(distanceKm)}</div>
                  </div>
                )}
                {busLoc?.updatedAt && (
                  <div className="bg-muted/50 rounded-lg p-3">
                    <div className="text-xs text-muted-foreground mb-1 flex items-center gap-1">
                      <Clock className="h-3 w-3" />
                      Last Updated
                    </div>
                    <div className="text-sm font-medium">{new Date(busLoc.updatedAt).toLocaleTimeString()}</div>
                  </div>
                )}
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <Button 
                  onClick={traceDistance} 
                  className="flex-1 gap-2"
                  disabled={!busLoc || !isTrackingActive}
                >
                  <Crosshair className="h-4 w-4" />
                  {autoTracking ? 'Tracking Active' : 'Trace My Distance'}
                </Button>
                <Button 
                  variant="outline" 
                  onClick={openDirections} 
                  disabled={!myLatLng || !busLoc}
                  className="flex-1 gap-2"
                >
                  <Navigation className="h-4 w-4" />
                  Open in Google Maps
                </Button>
              </div>

              {geoError && (
                <div className="mt-3 text-sm text-destructive flex items-center gap-2 bg-destructive/10 p-3 rounded-lg">
                  <AlertCircle className="h-4 w-4 flex-shrink-0" />
                  <span>{geoError}</span>
                </div>
              )}
            </CardContent>
          </Card>
        </motion.div>

        {messages.length > 0 && (
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="mt-4">
            <Card className="bg-card/95 backdrop-blur-md border-border/50">
              <CardHeader>
                <CardTitle className="text-lg">Messages from Driver</CardTitle>
                <CardDescription>Updates and notifications from your bus</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-2">
                  {messages.map(m => (
                    <div key={m.id} className="border rounded-lg p-3 flex items-start gap-3 hover:bg-muted/30 transition-colors">
                      <div className={`flex-shrink-0 ${m.type === 'good' ? 'text-green-500' : 'text-red-500'}`}>
                        {m.type === 'good' ? <Star className="h-5 w-5 fill-current" /> : <AlertCircle className="h-5 w-5" />}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="text-sm mb-1">{m.text}</div>
                        <div className="text-xs text-muted-foreground">{new Date(m.createdAt).toLocaleString()}</div>
                        {(m.image1 || m.image2) && (
                          <div className="flex gap-2 mt-2">
                            {m.image1 && <img src={m.image1} alt="Message" className="h-16 w-16 object-cover rounded border" />}
                            {m.image2 && <img src={m.image2} alt="Message" className="h-16 w-16 object-cover rounded border" />}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          </motion.div>
        )}
      </div>
    </div>
  );
};

export default StudentTrackBus;
