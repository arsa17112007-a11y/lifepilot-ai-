'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Plane } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { formatCurrency, formatDate, getStatusColor } from '@/lib/utils';

interface TravelPlan {
  id: string;
  destination: string;
  departureDate: string | null;
  returnDate: string | null;
  estimatedCost: number;
  currency: string;
  status: string;
  itinerary: string;
  notes: string;
}

export default function TravelPage() {
  const [plans, setPlans] = useState<TravelPlan[]>([]);
  const [destination, setDestination] = useState('');
  const [departureDate, setDepartureDate] = useState('');
  const [returnDate, setReturnDate] = useState('');
  const [preferences, setPreferences] = useState('');
  const [loading, setLoading] = useState(false);

  const load = async () => {
    const res = await fetch('/api/travel');
    if (res.ok) {
      const data = await res.json();
      setPlans(data.plans || []);
    }
  };

  useEffect(() => {
    const t = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(t);
  }, []);

  const handlePlanTrip = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!destination.trim()) return;
    setLoading(true);
    try {
      await fetch('/api/travel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          destination,
          departureDate: departureDate || undefined,
          returnDate: returnDate || undefined,
          preferences: { notes: preferences },
        }),
      });
      setDestination('');
      setPreferences('');
      await load();
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Travel Planner</h1>
          <p className="text-sm text-slate-500 mt-1">
            Generate itineraries with sandbox cost estimates; bookings pause for explicit human approval
          </p>
        </div>
        <Link href="/approvals">
          <Button variant="outline" size="sm">View Booking Approvals</Button>
        </Link>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Plane className="h-4 w-4 text-blue-600" />
              Plan a Trip
            </CardTitle>
            <CardDescription>Sandbox pricing clearly labeled</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handlePlanTrip} className="space-y-3">
              <Input
                value={destination}
                onChange={(e) => setDestination(e.target.value)}
                placeholder="Destination (e.g., Tokyo, Japan)"
                required
              />
              <div className="grid grid-cols-2 gap-2">
                <Input type="date" value={departureDate} onChange={(e) => setDepartureDate(e.target.value)} />
                <Input type="date" value={returnDate} onChange={(e) => setReturnDate(e.target.value)} />
              </div>
              <Textarea
                value={preferences}
                onChange={(e) => setPreferences(e.target.value)}
                placeholder="Preferences (budget, hotel style, direct flights...)"
              />
              <Button type="submit" disabled={loading} className="w-full">
                {loading ? 'Planning Trip...' : 'Plan Trip'}
              </Button>
            </form>
          </CardContent>
        </Card>

        <div className="lg:col-span-2 space-y-4">
          {plans.length === 0 ? (
            <Card>
              <CardContent className="py-10 text-center text-sm text-slate-500">
                No travel plans created yet.
              </CardContent>
            </Card>
          ) : (
            plans.map((p) => {
              let parsedItin: { days?: Array<{ day: number; activities: string[] }> } = {};
              try {
                parsedItin = JSON.parse(p.itinerary || '{}');
              } catch {}
              return (
                <Card key={p.id}>
                  <CardHeader className="flex flex-row items-center justify-between">
                    <div>
                      <CardTitle>{p.destination}</CardTitle>
                      <CardDescription>
                        {formatDate(p.departureDate)} → {formatDate(p.returnDate)} · Est.{' '}
                        {formatCurrency(p.estimatedCost, p.currency)} (Sandbox)
                      </CardDescription>
                    </div>
                    <Badge className={getStatusColor(p.status)}>{p.status}</Badge>
                  </CardHeader>
                  <CardContent className="space-y-2 text-sm">
                    {parsedItin.days?.map((d) => (
                      <div key={d.day} className="rounded bg-slate-50 p-2.5 border border-slate-100">
                        <span className="font-semibold text-slate-900">Day {d.day}:</span>{' '}
                        <span className="text-slate-600">{d.activities.join(' · ')}</span>
                      </div>
                    ))}
                  </CardContent>
                </Card>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
