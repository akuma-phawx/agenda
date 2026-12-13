/** Plans: the bigger things in one tab (travel and the house), switched with a toggle at the top. */
import { useState } from 'react';
import { HouseView } from './House';
import { TravelView } from './Travel';

type Part = 'travel' | 'house';
const saved = (): Part => (sessionStorage.getItem('plans') === 'house' ? 'house' : 'travel');

export function Plans() {
  const [part, setPart] = useState<Part>(saved);
  const pick = (p: Part) => { setPart(p); sessionStorage.setItem('plans', p); window.scrollTo(0, 0); };
  return (
    <>
      <div className="plans-switch">
        <div className="seg" role="tablist" aria-label="Plans">
          <button role="tab" aria-selected={part === 'travel'} className={part === 'travel' ? 'on' : ''} onClick={() => pick('travel')}>✈️ travel</button>
          <button role="tab" aria-selected={part === 'house'} className={part === 'house' ? 'on' : ''} onClick={() => pick('house')}>🏠 house</button>
        </div>
      </div>
      {part === 'travel' ? <TravelView /> : <HouseView />}
    </>
  );
}
