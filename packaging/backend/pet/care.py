"""Local care and companionship. Access is serialized by the character controller."""
from datetime import date, datetime
import json
import math
import os
import time
from pathlib import Path


LEVELS = ((0, '初次见面'), (15, '渐渐熟悉'), (45, '有点默契'),
          (100, '亲密伙伴'), (200, '朝夕相伴'))
CARE_ACTIONS = {
    'feed': ('吃点心', 2.8),
    'water': ('喝水', 2.6),
    'pet': ('摸摸头', 2.1),
}
PRESENCE_STEP = 5 * 60
PRESENCE_LIMIT = 30 * 60
PRESENCE_GAP = 25
PET_COOLDOWN = 10 * 60
NEEDS = {'feed': ('fullness', 28, 4), 'water': ('hydration', 32, 3)}


def level(points):
    return max(i for i, (threshold, _) in enumerate(LEVELS) if points >= threshold)


class Care:
    def __init__(self, path=None, wall_clock=time.time):
        self.path = Path(path) if path is not None else None
        self.wall_clock = wall_clock
        now = self.wall_clock()
        self.document = dict(version=1, points=0, fullness=58, hydration=55,
                             needs_at=now, petted_at=None, day=self._day(now), seconds=0)
        if self.path and self.path.exists():
            try:
                saved = json.loads(self.path.read_text(encoding='utf-8'))
                if self._valid(saved):
                    self.document = saved
            except (OSError, ValueError):
                pass
        self.clients = {}
        self.covered = []
        self.moment = None
        self.sequence = 0

    @staticmethod
    def _day(now):
        return datetime.fromtimestamp(now).date().isoformat()

    def _valid(self, document):
        def number(key, low=0, high=math.inf):
            value = document[key]
            return type(value) in (float, int) and low <= value <= high and math.isfinite(value)

        if not isinstance(document, dict) or set(document) != set(self.document):
            return False
        try:
            return (type(document['version']) is int and document['version'] == 1
                    and type(document['points']) is int and 0 <= document['points'] <= 10**12
                    and number('fullness', 0, 100) and number('hydration', 0, 100)
                    and number('needs_at') and (document['petted_at'] is None or number('petted_at'))
                    and date.fromisoformat(document['day']).isoformat() == document['day']
                    and number('seconds', 0, PRESENCE_LIMIT))
        except (TypeError, OverflowError, ValueError):
            return False

    def _needs(self, now):
        elapsed = max(0, now - self.document['needs_at'])
        return {key: max(0, self.document[key] - elapsed / interval)
                for key, interval in (('fullness', 900), ('hydration', 600))}

    def _save(self, document):
        if self.path:
            temporary = self.path.with_suffix('.tmp')
            temporary.write_text(json.dumps(document, ensure_ascii=False) + '\n', encoding='utf-8')
            os.replace(temporary, self.path)
        self.document = document

    def _record(self, kind, outcome, added=0, previous=0):
        self.sequence += 1
        current = level(self.document['points'])
        self.moment = dict(sequence=self.sequence, kind=kind, outcome=outcome, added=added,
                           level_up=LEVELS[current][1] if current > previous else None)

    def interact(self, kind):
        if kind not in CARE_ACTIONS:
            raise ValueError('未知照料互动')
        now = self.wall_clock()
        document = self.document.copy()
        previous = level(document['points'])
        if kind in NEEDS:
            needs = self._needs(now)
            key, amount, points = NEEDS[kind]
            if needs[key] >= 80:
                self._record(kind, 'satisfied', previous=previous)
                return False
            needs[key] = min(100, needs[key] + amount)
            document.update(needs, needs_at=max(now, document['needs_at']))
        else:
            last = document['petted_at']
            if last is not None and now - last < PET_COOLDOWN:
                self._record(kind, 'satisfied', previous=previous)
                return False
            points = 2
            document['petted_at'] = now
        document['points'] += points
        self._save(document)
        self._record(kind, 'accepted', points, previous)
        return True

    def presence(self, client, tick):
        # A client must bookend its own interval. Merge overlapping intervals
        # so two open windows count as one, even when their timers are staggered.
        self.clients = {key: start for key, start in self.clients.items() if tick - start <= PRESENCE_GAP}
        start = self.clients.get(client, tick)
        self.clients[client] = tick
        self.covered = [(a, b) for a, b in self.covered if tick - b <= PRESENCE_GAP]
        if start == tick:
            if self.path and not self.path.exists():
                self._save(self.document)
            return
        now = self.wall_clock()
        today = self._day(now)
        document = self.document.copy()
        if today > document['day']:
            midnight = datetime.combine(date.fromisoformat(today), datetime.min.time()).timestamp()
            start = max(start, tick - max(0, now - midnight))
            document.update(day=today, seconds=0)
        elapsed = tick - start - sum(max(0, b - max(a, start)) for a, b in self.covered)
        before = document['seconds']
        document['seconds'] = min(PRESENCE_LIMIT, before + max(0, elapsed))
        if document['seconds'] == before:
            return
        points = 2 * (int(document['seconds'] // PRESENCE_STEP) - int(before // PRESENCE_STEP))
        previous = level(document['points'])
        document['points'] += points
        self._save(document)
        first_overlap = next((i for i, (_, end) in enumerate(self.covered) if end >= start), len(self.covered))
        if first_overlap < len(self.covered):
            start = min(start, self.covered[first_overlap][0])
        self.covered[first_overlap:] = [(start, tick)]
        if points:
            self._record('presence', 'accepted', points, previous)

    def snapshot(self):
        now = self.wall_clock()
        points = self.document['points']
        index = level(points)
        threshold, label = LEVELS[index]
        upcoming = LEVELS[index + 1] if index + 1 < len(LEVELS) else None
        seconds = self.document['seconds'] if self._day(now) <= self.document['day'] else 0
        return {
            'points': points, 'level': label, 'level_start': threshold,
            'next_points': upcoming[0] if upcoming else None,
            'next_level': upcoming[1] if upcoming else None,
            **{key: round(value) for key, value in self._needs(now).items()},
            'today_minutes': int(seconds // 60), 'step_minutes': PRESENCE_STEP // 60,
            'limit_minutes': PRESENCE_LIMIT // 60, 'moment': self.moment,
        }
