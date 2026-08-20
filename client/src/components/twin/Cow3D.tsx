import { useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import { Billboard, Text } from '@react-three/drei'
import * as THREE from 'three'
import type { Animal } from '@/store/herd'
import { BAND_META } from '@/lib/telemetry'

/**
 * Emissive strength per band. Escalating glow, so a critical animal reads as
 * different from a high one across a crowded pasture, not merely redder.
 */
const EMISSIVE = { normal: 0.15, moderate: 0.4, high: 0.8, critical: 1.15 } as const

/**
 * Low-poly cow built from a handful of boxes so a whole herd stays at 60fps.
 * Colour + emissive intensity encode the risk band; high and critical animals
 * pulse, with critical pulsing faster.
 */
export default function Cow3D({
  animal,
  selected,
  onSelect,
}: {
  animal: Animal
  selected: boolean
  onSelect: (id: string) => void
}) {
  const group = useRef<THREE.Group>(null)
  const [hovered, setHovered] = useState(false)
  const color = BAND_META[animal.band].hex
  const emissive = EMISSIVE[animal.band]

  useFrame((state) => {
    if (!group.current) return
    // graze toward the store position
    group.current.position.x += (animal.pos.x - group.current.position.x) * 0.02
    group.current.position.z += (animal.pos.z - group.current.position.z) * 0.02
    if (animal.band === 'high' || animal.band === 'critical') {
      // Critical pulses faster and higher — urgency you can read from across
      // the scene without hunting for the colour.
      const rate = animal.band === 'critical' ? 6.5 : 4
      const lift = animal.band === 'critical' ? 0.1 : 0.06
      const p = (Math.sin(state.clock.elapsedTime * rate) + 1) / 2
      group.current.position.y = 0.02 + p * lift
    }
  })

  const mat = (extra = 0) => (
    <meshStandardMaterial
      color={color}
      emissive={color}
      emissiveIntensity={emissive + extra + (hovered ? 0.4 : 0)}
      roughness={0.4}
      metalness={0.1}
    />
  )

  return (
    <group
      ref={group}
      position={[animal.pos.x, 0, animal.pos.z]}
      scale={selected || hovered ? 1.18 : 1}
      onPointerOver={(e) => {
        e.stopPropagation()
        setHovered(true)
        document.body.style.cursor = 'pointer'
      }}
      onPointerOut={() => {
        setHovered(false)
        document.body.style.cursor = 'auto'
      }}
      onClick={(e) => {
        e.stopPropagation()
        onSelect(animal.id)
      }}
    >
      {/* body */}
      <mesh position={[0, 1.05, 0]} castShadow>
        <boxGeometry args={[2.1, 1.1, 1]} />
        {mat()}
      </mesh>
      {/* head */}
      <mesh position={[1.25, 1.25, 0]} castShadow>
        <boxGeometry args={[0.7, 0.7, 0.65]} />
        {mat()}
      </mesh>
      {/* ear-tag beacon */}
      <mesh position={[1.4, 1.55, 0.35]}>
        <sphereGeometry args={[0.09, 8, 8]} />
        <meshBasicMaterial color="#7DF0FF" />
      </mesh>
      {/* legs */}
      {[
        [0.8, 0.35],
        [0.8, -0.35],
        [-0.8, 0.35],
        [-0.8, -0.35],
      ].map(([x, z], i) => (
        <mesh key={i} position={[x, 0.4, z]} castShadow>
          <boxGeometry args={[0.28, 0.8, 0.28]} />
          {mat(-0.05)}
        </mesh>
      ))}

      {/* selection ring */}
      {(selected || hovered) && (
        <mesh position={[0, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[1.7, 1.9, 40]} />
          <meshBasicMaterial color={color} transparent opacity={0.8} side={THREE.DoubleSide} />
        </mesh>
      )}

      {/* hover label */}
      {(hovered || selected) && (
        <Billboard position={[0, 2.4, 0]}>
          <Text fontSize={0.55} color="#E9F1F4" anchorX="center" outlineWidth={0.02} outlineColor="#05090F">
            {animal.name} · {animal.risk}
          </Text>
        </Billboard>
      )}
    </group>
  )
}
