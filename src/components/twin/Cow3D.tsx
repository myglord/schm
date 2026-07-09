import { useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import { Billboard, Text } from '@react-three/drei'
import * as THREE from 'three'
import type { Animal } from '@/store/herd'

const BAND_COLOR: Record<string, string> = {
  healthy: '#26E0A6',
  watch: '#FFB454',
  high: '#FF5C4E',
}

/**
 * Low-poly cow built from a handful of boxes so a whole herd stays at 60fps.
 * Colour + emissive intensity encode the risk band; high-risk animals pulse.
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
  const color = BAND_COLOR[animal.band]
  const emissive = animal.band === 'high' ? 0.9 : animal.band === 'watch' ? 0.4 : 0.15

  useFrame((state) => {
    if (!group.current) return
    // graze toward the store position
    group.current.position.x += (animal.pos.x - group.current.position.x) * 0.02
    group.current.position.z += (animal.pos.z - group.current.position.z) * 0.02
    if (animal.band === 'high') {
      const p = (Math.sin(state.clock.elapsedTime * 4) + 1) / 2
      group.current.position.y = 0.02 + p * 0.06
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
